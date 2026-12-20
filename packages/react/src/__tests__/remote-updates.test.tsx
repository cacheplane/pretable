import "@testing-library/jest-dom/vitest";
import {
  createRemoteModel,
  type PretableRemoteNotice,
  type PretableRemoteProvider,
  type PretableRemoteResult,
} from "@pretable/core";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { PretableRemoteUpdates } from "../public_api";

type Message = PretableRemoteResult<PretableRemoteNotice>;
type Columns = readonly [
  { id: "value"; accessor: () => number; type: "number" },
];

afterEach(cleanup);

// A proven empty result still watches, without any rendered rows.
async function setup(refuseRoot = false) {
  let send!: (message: Message) => void;
  let opens = 0;
  const provider: PretableRemoteProvider<{ value: number }, Columns> = {
    capabilities: {
      rangeAccess: "ordinal",
      exactCounts: true,
      consistency: "immutable",
      fields: { value: { type: "number", operators: [] } },
      comparisons: ["binary@1"],
      aggregates: [],
      search: false,
      summaries: { filtered: "unavailable", all: "unavailable" },
      maxGroupDepth: 1,
      maxRangeSize: 100,
    },
    open: vi.fn(),
    read: async (request) => ({
      ok: true,
      value: { ...request, siblingCount: 0, entries: [] },
    }),
    summary: vi.fn(),
    release: async () => {},
    notifications: {
      async open(_, queryKey) {
        return {
          ok: true,
          value: {
            queryKey,
            resultToken: "private-token",
            sessionId: "private-session-" + ++opens,
            rootCount: 0,
            changes: { streamId: "private-stream", cursor: "p" },
          },
        };
      },
      async *watch({ signal }) {
        while (!signal.aborted) {
          const message = await new Promise<Message | undefined>((resolve) => {
            send = resolve;
            signal.addEventListener("abort", () => resolve(undefined), {
              once: true,
            });
          });
          if (!message) return;
          yield message;
        }
      },
    },
  };
  const model = createRemoteModel(provider, {
    notifications: true,
    ...(refuseRoot ? { estimateResponseBytes: () => NaN } : {}),
  });
  const query = {
    source: "private-source",
    authScope: "private-auth",
    schemaVersion: "1",
    registryVersion: "1",
    comparison: "binary@1",
    locale: "en",
    filters: [],
    rowGroups: [],
    sort: [],
    groupSort: [],
    aggregates: [],
    projection: ["value"],
  } as const;
  await model.setQuery(query);
  if (!refuseRoot) expect(model.getStatus()).toMatchObject({ state: "ready" });
  const { unmount } = render(<PretableRemoteUpdates model={model} />);
  return {
    model,
    query,
    unmount,
    notifications: provider.notifications!,
    status: screen.getByRole("status"),
    refresh: screen.getByRole("button", { name: "Refresh" }),
    deliver: (message: Message) => act(async () => send(message)),
  };
}

const change = {
  ok: true,
  value: { kind: "changed", previous: "p", cursor: "q" },
} as const;

test("announces a change once through duplicate edges and reconnection", async () => {
  const { model, status, deliver, unmount } = await setup();
  expect(status).toHaveAttribute("aria-live", "polite");
  expect(status).toHaveTextContent("Checking for updates");
  await deliver({ ok: true, value: { kind: "caught-up", cursor: "p" } });
  expect(status).toHaveTextContent("Watching for updates");
  const view = model.getSnapshot();
  await deliver(change);
  expect(status).toHaveTextContent("Updates available");
  const changed = vi.fn();
  const observer = new MutationObserver(changed);
  observer.observe(status, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  await deliver(change);
  await deliver({
    ok: true,
    value: { kind: "changed", previous: "q", cursor: "r" },
  });
  await deliver({ ok: false, error: { code: "transient" } });
  expect(screen.getByText("Reconnecting")).toBeVisible();
  expect(screen.getByRole("status")).toBe(status);
  expect(status).toHaveTextContent("Updates available");
  expect(changed).not.toHaveBeenCalled();
  observer.disconnect();
  expect(model.getSnapshot()).toBe(view);
  expect(document.body.innerHTML).not.toContain("private-");
  unmount();
  expect(model.getDiagnostics().listeners).toBe(0);
  model.dispose();
});

test("keeps Refresh focused and announces a successful same-token replacement", async () => {
  const { model, notifications, refresh, status, deliver } = await setup();
  await deliver(change);
  let resume!: () => void;
  const paused = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const open = notifications.open;
  notifications.open = vi.fn(async (...args: Parameters<typeof open>) => {
    await paused;
    return open(...args);
  });
  const request = vi.spyOn(model, "refresh");
  refresh.focus();
  fireEvent.click(refresh);
  await act(async () => {
    await model.demandViewport({ start: 0, end: 10000 });
  });
  expect(status).toHaveTextContent(/Refreshing….*[Ss]tale/);
  expect(refresh).toHaveFocus();
  expect(refresh).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(refresh);
  expect(notifications.open).toHaveBeenCalledTimes(1);
  await act(async () => {
    resume();
    await request.mock.results[0]!.value;
  });
  expect(status).toHaveTextContent("Refreshed");
  expect(status).toHaveTextContent("Checking for updates");
  expect(refresh).toHaveFocus();
  expect(refresh).not.toHaveAttribute("aria-disabled", "true");
  await deliver(change);
  expect(status).toHaveTextContent(/^Updates available$/);
  await deliver({ ok: true, value: { kind: "gap" } });
  expect(status).toHaveTextContent(/^Refresh required$/);
  model.dispose();
});

test("does not announce success for a query that supersedes Refresh", async () => {
  const { model, query, refresh, status } = await setup();
  const request = vi.spyOn(model, "refresh");
  await act(async () => {
    fireEvent.click(refresh);
    await model.setQuery({ ...query, authScope: "other" });
    await request.mock.results[0]!.value;
  });
  expect(status).toHaveTextContent(/^Checking for updates$/);
  model.dispose();
});

test("distinguishes a gap from a failed refresh with stale data", async () => {
  const { model, notifications, status, refresh, deliver } = await setup();
  await deliver(change);
  await deliver({ ok: true, value: { kind: "gap" } });
  expect(status).toHaveTextContent(/^Refresh required$/);
  notifications.open = async () => ({
    ok: false,
    error: { code: "transient" },
  });
  const request = vi.spyOn(model, "refresh");
  refresh.focus();
  await act(async () => {
    fireEvent.click(refresh);
    await request.mock.results[0]!.value;
  });
  expect(status).toHaveTextContent(
    /Refresh failed.*[Ss]tale.*Refresh required/,
  );
  expect(refresh).toHaveFocus();
  expect(refresh).not.toHaveAttribute("aria-disabled", "true");
  model.dispose();
});

test("expiry takes precedence over a pending change", async () => {
  const { model, status, refresh, deliver } = await setup();
  await deliver(change);
  await deliver({ ok: false, error: { code: "expired" } });
  expect(status).toHaveTextContent(/expired.*Refresh required/);
  expect(status).not.toHaveTextContent("Updates available");
  expect(refresh).toBeEnabled();
  model.dispose();
});

test("session denial removes the action and any update notice", async () => {
  const { model, status, deliver } = await setup();
  await deliver(change);
  await deliver({
    ok: false,
    error: { code: "unauthorized", scope: "session" },
  });
  expect(status).toHaveTextContent(/^Access denied$/);
  expect(screen.queryByRole("button")).toBeNull();
  expect(document.body).not.toHaveTextContent("Updates available");
  model.dispose();
});

test("a refused initial root leaves Refresh actionable", async () => {
  const { model, status, refresh } = await setup(true);
  expect(status).toHaveTextContent("Refresh required");
  expect(refresh).not.toHaveAttribute("aria-disabled", "true");
  model.dispose();
});
test("a rejected replacement without a retained query offers no inert Refresh action", async () => {
  const { model, query } = await setup();
  await act(async () => {
    await model.setQuery({
      ...query,
      authScope: "different",
      registryVersion: "",
    });
  });
  expect(screen.queryByRole("button")).toBeNull();
  model.dispose();
});
