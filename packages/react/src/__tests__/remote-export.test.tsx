// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  createRemoteModel,
  type PretableRemoteExportAdapter,
  type PretableRemoteExportJob,
} from "@pretable/core";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { StrictMode, useSyncExternalStore } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { RemoteExport } from "../remote/remote-export";
import { fixture } from "./remote-fixture";

const options = { columns: ["amount"], registryVersion: "1", bom: true };
const start = "Export all matching rows";
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) =>
  act(async () => {
    fireEvent.click(button(name));
  });

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function View({
  model,
  announce,
}: {
  model: ReturnType<typeof fixture>["model"];
  announce?: (message: string) => void;
}) {
  const snapshot = useSyncExternalStore(model.subscribe, model.getSnapshot);
  return (
    <RemoteExport
      model={model}
      snapshot={snapshot}
      options={options}
      announce={announce}
    />
  );
}

async function settle(promise: Promise<void>) {
  await vi.advanceTimersByTimeAsync(50);
  await promise;
}

async function setup(sessionLifetime?: number) {
  vi.useFakeTimers();
  const f = fixture(true, 100);
  f.model.dispose();
  let queued!: PretableRemoteExportJob;
  const createdAt = Date.now();
  function ready() {
    return {
      ok: true,
      value: {
        ...queued,
        state: "ready",
        recordCount: 200,
        filename: "orders.csv",
        format: "csv",
        expiresAt: createdAt + 5000,
      },
    } as const;
  }
  type Adapter = PretableRemoteExportAdapter;
  const adapter = {
    create: vi.fn<Adapter["create"]>(async ({ session }) => {
      queued = {
        state: "queued",
        jobId: "private-job",
        createdAt,
        resultToken: session.resultToken,
        queryKey: session.queryKey,
      };
      return { ok: true, value: queued };
    }),
    status: vi.fn<Adapter["status"]>(async () => ready()),
    cancel: vi.fn<Adapter["cancel"]>(async () => ({
      ok: true,
      value: { ...queued, state: "cancelled" },
    })),
    download: vi.fn<Adapter["download"]>(async () => ({
      ok: true,
      value: undefined,
    })),
  };
  if (sessionLifetime !== undefined) {
    const open = f.provider.open;
    f.provider.open = async (...args) => {
      const result = await open(...args);
      return result.ok
        ? {
            ...result,
            value: { ...result.value, expiresAt: Date.now() + sessionLifetime },
          }
        : result;
    };
  }
  const model = createRemoteModel(f.provider, { exportAdapter: adapter });
  await settle(model.setQuery(f.query));
  f.read.mockClear();
  const announce = vi.fn();
  const view = render(
    <StrictMode>
      <View model={model} announce={announce} />
    </StrictMode>,
  );
  return { ...f, ...view, model, adapter, createdAt, announce, ready };
}

it("disables full export without an adapter", async () => {
  const { model, query } = fixture();
  await model.setQuery(query);
  render(<View model={model} />);
  expect(button(start)).toBeDisabled();
  model.dispose();
});

it("tracks a captured result through Refresh without reading more rows", async () => {
  const { model, adapter, read, createdAt, announce, container } =
    await setup();
  await click(start);
  expect(adapter.create).toHaveBeenCalledTimes(1);
  expect(adapter.create.mock.calls[0]![0]).toMatchObject({
    ...options,
    idempotencyKey: expect.any(String),
  });
  expect(button(start)).toBeDisabled();
  expect(
    screen.getByRole("progressbar", { name: /Export/ }),
  ).not.toHaveAttribute("value");
  expect(screen.getByText(/Export queued/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Download CSV" })).toBeNull();
  expect(read).not.toHaveBeenCalled();
  await act(() => settle(model.refresh()));
  read.mockClear();
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(adapter.status).toHaveBeenCalledTimes(1);
  expect(container).toHaveTextContent(/previous view/i);
  expect(container).toHaveTextContent(new Date(createdAt).toLocaleString());
  expect(container).toHaveTextContent("200 rows");
  expect(container).toHaveTextContent("orders.csv");
  expect(container.innerHTML).not.toMatch(/private-job|sample|team|v1/);
  expect(container.querySelector("[aria-live]")).toBeNull();
  expect(announce).toHaveBeenLastCalledWith(
    expect.stringMatching(/Export ready/),
  );
  await click("Download CSV");
  expect(adapter.download).toHaveBeenCalledWith(
    "private-job",
    expect.anything(),
  );
  expect(read).not.toHaveBeenCalled();
  model.dispose();
});

it("accepts the server outcome when cancellation races completion", async () => {
  const { model, adapter, ready } = await setup();
  await click(start);
  await click("Cancel export");
  expect(screen.getByText(/Export cancelled/)).toBeVisible();
  expect(screen.queryByRole("progressbar")).toBeNull();
  await click(start);
  adapter.cancel.mockResolvedValueOnce(ready());
  await click("Cancel export");
  expect(adapter.cancel).toHaveBeenCalledTimes(2);
  expect(button("Download CSV")).toBeEnabled();
  model.dispose();
});

it("retries a failed transport with the original key and no duplicate start", async () => {
  const { model, adapter } = await setup();
  adapter.create.mockResolvedValueOnce({
    ok: false,
    error: { code: "timeout" },
  });
  await click(start);
  expect(button(start)).toBeDisabled();
  await click("Retry export");
  expect(adapter.create.mock.calls[1]![0]).toEqual(
    adapter.create.mock.calls[0]![0],
  );
  expect(button("Cancel export")).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Retry export" })).toBeNull();
  model.dispose();
});

it("offers regeneration after artifact expiry with a fresh key", async () => {
  const { model, adapter } = await setup();
  await click(start);
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(button("Download CSV")).toBeEnabled();
  await act(() => vi.advanceTimersByTimeAsync(4000));
  expect(screen.queryByRole("button", { name: "Download CSV" })).toBeNull();
  expect(screen.getByText(/Export expired/)).toBeVisible();
  await click(start);
  expect(adapter.create.mock.calls[1]![0].idempotencyKey).not.toEqual(
    adapter.create.mock.calls[0]![0].idempotencyKey,
  );
  model.dispose();
});

it("requires a fresh view after the captured version expires", async () => {
  const { model, adapter, container } = await setup();
  adapter.create.mockResolvedValueOnce({
    ok: false,
    error: { code: "expired" },
  });
  await click(start);
  expect(container).toHaveTextContent(/Refresh required/);
  expect(button(start)).toBeDisabled();
  await act(() => settle(model.refresh()));
  expect(button(start)).toBeEnabled();
  expect(container).not.toHaveTextContent(/Refresh required/);
  await click(start);
  expect(adapter.create).toHaveBeenCalledTimes(2);
  model.dispose();
});

it("clears protected metadata on scope change and on download denial", async () => {
  const { model, adapter, query, container } = await setup();
  await click(start);
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(button("Download CSV")).toBeEnabled();
  await act(() => settle(model.setQuery({ ...query, authScope: "other" })));
  expect(container).not.toHaveTextContent(/orders.csv|200 rows|Download CSV/);
  await click(start);
  await act(() => vi.advanceTimersByTimeAsync(1000));
  adapter.download.mockResolvedValueOnce({
    ok: false,
    error: { code: "unauthorized", scope: "session" },
  });
  await click("Download CSV");
  expect(container).not.toHaveTextContent(/orders.csv|200 rows|Download CSV/);
  expect(button(start)).toBeDisabled();
  model.dispose();
});

it("checks a quiet external model's expiry before replacing its job", async () => {
  const { model, adapter } = await setup(1500);
  await click(start);
  await act(() => vi.advanceTimersByTimeAsync(2000));
  await click(start);
  expect(button(start)).toBeDisabled();
  expect(button("Download CSV")).toBeEnabled();
  expect(adapter.create).toHaveBeenCalledTimes(1);
  model.dispose();
});

it("reports unsupported serialization without offering transport retry", async () => {
  const { model, adapter, container } = await setup();
  adapter.create.mockResolvedValueOnce({
    ok: false,
    error: { code: "unsupported-query" },
  });
  await click(start);
  expect(container).toHaveTextContent(/unsupported/i);
  expect(screen.queryByRole("button", { name: "Retry export" })).toBeNull();
  model.dispose();
});

it("leaves a pending job running when its view detaches", async () => {
  const { model, adapter, unmount, announce } = await setup();
  await click(start);
  unmount();
  announce.mockClear();
  await vi.advanceTimersByTimeAsync(1000);
  expect(adapter.cancel).not.toHaveBeenCalled();
  expect(announce).not.toHaveBeenCalled();
  expect(model.exportJob?.getSnapshot().job?.state).toBe("ready");
  model.dispose();
});

it("keeps retry tied to the previous view after a create timeout and Refresh", async () => {
  const { model, adapter } = await setup();
  adapter.create.mockResolvedValueOnce({
    ok: false,
    error: { code: "timeout" },
  });
  await click(start);
  expect(button("Retry export")).toHaveAccessibleDescription(/current view/i);
  expect(button(start)).toBeDisabled();
  await act(() => settle(model.refresh()));
  expect(button("Retry export")).toHaveAccessibleDescription(/previous view/i);
  expect(button(start)).toBeEnabled();
  await click(start);
  const [first, second] = adapter.create.mock.calls;
  expect(second![0].session.sessionId).not.toBe(first![0].session.sessionId);
  expect(second![0].idempotencyKey).not.toBe(first![0].idempotencyKey);
  expect(button("Cancel export")).toHaveAccessibleDescription(/current view/i);
  model.dispose();
});

it("does not start a different session from an old render", async () => {
  const { model, adapter, rerender } = await setup();
  rerender(
    <RemoteExport
      model={model}
      snapshot={model.getSnapshot()}
      options={options}
    />,
  );
  await act(() => settle(model.refresh()));
  await click(start);
  expect(adapter.create).not.toHaveBeenCalled();
  model.dispose();
});

it("handles an unavailable key generator and allows another start", async () => {
  const { model, adapter, announce, container } = await setup();
  vi.stubGlobal("crypto", {});
  try {
    await click(start);
  } finally {
    vi.unstubAllGlobals();
  }
  expect(adapter.create).not.toHaveBeenCalled();
  expect(announce).toHaveBeenLastCalledWith("Could not start export.");
  await click(start);
  expect(container).not.toHaveTextContent("Could not start export.");
  expect(adapter.create).toHaveBeenCalledTimes(1);
  model.dispose();
});

it("reports rejected starts without exposing the failure details", async () => {
  const { model, adapter, announce, container } = await setup();
  vi.spyOn(model.exportJob!, "start").mockRejectedValueOnce(
    new Error("private-session"),
  );
  await click(start);
  expect(adapter.create).not.toHaveBeenCalled();
  expect(announce).toHaveBeenLastCalledWith("Could not start export.");
  expect(container).not.toHaveTextContent("private-session");
  model.dispose();
});

it("retries delivery of a ready export instead of offering a second download", async () => {
  const { model, adapter } = await setup();
  await click(start);
  await act(() => vi.advanceTimersByTimeAsync(1000));
  adapter.download.mockResolvedValueOnce({
    ok: false,
    error: { code: "timeout" },
  });
  await click("Download CSV");
  expect(screen.queryByRole("button", { name: "Download CSV" })).toBeNull();
  await click("Retry download");
  expect(adapter.download).toHaveBeenCalledTimes(2);
  expect(adapter.create).toHaveBeenCalledTimes(1);
  expect(button("Download CSV")).toBeEnabled();
  model.dispose();
});

it("shows one retry action after a failed cancellation even on remount", async () => {
  const { model, adapter, unmount } = await setup();
  await click(start);
  adapter.cancel.mockResolvedValueOnce({
    ok: false,
    error: { code: "timeout" },
  });
  await click("Cancel export");
  unmount();
  render(<View model={model} />);
  expect(screen.queryByRole("button", { name: "Cancel export" })).toBeNull();
  await click("Retry cancellation");
  expect(adapter.cancel).toHaveBeenCalledTimes(2);
  expect(screen.getByText(/Export cancelled/)).toBeVisible();
  model.dispose();
});

it("keeps cancellation available after a failed status poll", async () => {
  const { model, adapter } = await setup();
  await click(start);
  adapter.status.mockResolvedValueOnce({
    ok: false,
    error: { code: "timeout" },
  });
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(button("Cancel export")).toBeEnabled();
  await click("Retry export");
  expect(adapter.status).toHaveBeenCalledTimes(2);
  expect(adapter.cancel).not.toHaveBeenCalled();
  expect(button("Download CSV")).toBeEnabled();
  model.dispose();
});
