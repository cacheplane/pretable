// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PretableRemoteUpdates, PretableSurface } from "../public_api";
import { remoteColumns } from "./remote-fixture";
import { liveFixture, tick } from "./remote-live-fixture";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const button = (name: string) => screen.getByRole("button", { name });
const status = () => screen.getByRole("status");
const viewport = () =>
  document.querySelector<HTMLElement>("[data-pretable-scroll-viewport]")!;
const props = {
  columns: remoteColumns,
  ariaLabel: "Orders",
  viewportHeight: 72,
  overscan: 0,
};
const denial = {
  ok: false,
  error: { code: "unauthorized", scope: "session" },
} as const;

it("owns one subscription in StrictMode and replaces the model only on a real opt-in change", async () => {
  const { provider, query, open, started, release } = liveFixture();
  const grid = (liveValues: boolean) => (
    <StrictMode>
      <PretableSurface
        {...props}
        remoteProvider={provider}
        remoteQuery={query}
        remoteOptions={{ notifications: true, liveValues }}
      />
    </StrictMode>
  );
  const view = render(grid(false));
  await tick();
  view.rerender(grid(false));
  await tick();
  expect(open).toHaveBeenCalledTimes(1);
  view.rerender(grid(true));
  await tick();
  expect(open).toHaveBeenCalledTimes(2);
  fireEvent.click(button("Pause"));
  view.rerender(grid(true));
  await tick();
  expect(button("Resume")).toBeVisible();
  expect(started).toHaveBeenCalledTimes(2);
  expect(release).toHaveBeenCalledTimes(1);
  view.unmount();
  await tick();
  expect(release).toHaveBeenCalledTimes(2);
});

it("keeps the native toggle focused through paused reconnect and hands focus to Refresh on a gap", async () => {
  const { model, start, deliver, change, pull, started } = liveFixture();
  await start();
  render(
    <>
      <PretableSurface {...props} remoteModel={model} />
      <PretableRemoteUpdates model={model} />
    </>,
  );
  await tick();
  const toggle = screen.getAllByRole("button", { name: "Pause" })[0]!;
  const refresh = screen.getAllByRole("button", { name: "Refresh" })[0]!;
  toggle.focus();
  // jsdom leaves keyboard activation to the host. Verify the native action is not intercepted.
  expect(fireEvent.keyDown(toggle, { key: "Enter" })).toBe(true);
  fireEvent.click(toggle);
  expect(screen.getAllByRole("button", { name: "Resume" })).toHaveLength(2);
  expect(toggle).toHaveFocus();
  await change();
  await deliver({ ok: false, error: { code: "transient" } });
  for (const region of screen.getAllByRole("status"))
    expect(region).toHaveTextContent(/Paused.*Updates available.*Reconnecting/);
  expect(fireEvent.keyDown(toggle, { key: " " })).toBe(true);
  expect(fireEvent.keyUp(toggle, { key: " " })).toBe(true);
  fireEvent.click(toggle);
  expect(toggle).toHaveAccessibleName("Pause");
  expect(toggle).toHaveFocus();
  await tick(1100);
  expect(started).toHaveBeenCalledTimes(2);
  expect(pull).not.toHaveBeenCalled();
  await deliver({ ok: true, value: { kind: "gap" } });
  expect(refresh).toHaveFocus();
  expect(toggle).not.toBeInTheDocument();
  expect(screen.getAllByRole("status")[0]).toHaveTextContent(
    "Refresh required",
  );

  fireEvent.click(refresh);
  await tick();
  expect(refresh).toHaveFocus();
  await deliver(denial);
  expect(screen.getAllByRole("status")[0]).toHaveFocus();
  expect(screen.queryByRole("button")).toBeNull();
});

it.each(["cell", "viewport", "outside"])(
  "respects focus on %s when the session is denied",
  async (where) => {
    const { model, start, deliver } = liveFixture();
    await start();
    render(
      <>
        <PretableSurface {...props} remoteModel={model} remoteLoadedCsv />
        <input aria-label="outside" />
      </>,
    );
    await tick();
    const outside = screen.getByLabelText("outside");
    const region = status();
    if (where === "cell") fireEvent.click(screen.getByText("20"));
    else (where === "viewport" ? viewport() : outside).focus();
    await deliver(denial);
    expect(region).toHaveTextContent(/^Access denied$/);
    expect(where === "outside" ? outside : region).toHaveFocus();
    expect(screen.queryByText("20")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  },
);

it("keeps authorized focus and selection on a range-only denial", async () => {
  const { model, start, read } = liveFixture(4, 2);
  await start();
  render(
    <PretableSurface {...props} viewportHeight={35} remoteModel={model} />,
  );
  await tick();
  const cell = screen.getByText("10");
  fireEvent.click(cell);
  fireEvent.keyDown(cell, { key: " " });
  read.mockResolvedValueOnce({
    ok: false,
    error: { code: "unauthorized", scope: "range" },
  });
  await act(async () => {
    await model.demandViewport({ start: 2, end: 4 });
  });
  expect(status()).toHaveTextContent("Refresh required");
  expect(screen.getByText("10")).toHaveFocus();
  expect(screen.getByLabelText("Select row 1")).toBeChecked();
  expect(model.getDiagnostics().selectedIds).toBe(1);
});

it("retains the latest checked row, focus and offset, clearing each fresh range at B and totals-only C", async () => {
  const { model, start, checkpoint, change, pull, read } = liveFixture(4);
  await start();
  render(
    <PretableSurface
      {...props}
      overscan={2}
      remoteModel={model}
      remoteSummaries={["filtered", "all"]}
    />,
  );
  await tick();
  const cell = screen.getByText("20");
  const checkbox = screen.getByLabelText("Select row 2");
  function select() {
    fireEvent.click(screen.getByText("10"));
    fireEvent.click(cell, { shiftKey: true });
    expect(model.getDiagnostics().cellRanges).toBe(1);
  }
  select();
  fireEvent.keyDown(cell, { key: " " });
  expect(screen.getByText("115")).toBeVisible();
  for (const [before, after, total] of [
    ["A", "B", "120"],
    ["B", "C", "125"],
  ] as const) {
    fireEvent.scroll(viewport(), { target: { scrollTop: 7 } });
    expect(viewport().scrollTop).toBe(7);
    await change(before, after);
    await tick(1000);
    expect(status()).toHaveTextContent(
      "Cell range cleared because values were updated",
    );
    expect(model.getDiagnostics()).toMatchObject({
      cellRanges: 0,
      selectedIds: 1,
    });
    expect(checkbox).toBeChecked();
    expect(cell).toHaveTextContent("25");
    expect(cell).toHaveFocus();
    expect(viewport().scrollTop).toBe(7);
    expect(screen.getByText(total)).toBeVisible();
    expect(screen.getByText("80")).toBeVisible();
    await checkpoint(after);
    if (after === "B") select();
  }
  expect(pull).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenCalledTimes(1);
  fireEvent.click(button("Refresh"));
  await tick();
  expect(model.getDiagnostics().selectedIds).toBe(0);
});

it("waits for both layouts, uses both scopes and blocks stale transfers before a delayed root presents", async () => {
  const { model, start, change, checkpoint, pull } = liveFixture();
  await start();
  const save = vi.fn();
  const register = model.registerView!;
  let release!: () => void;
  const preparing = new Promise<void>((resolve) => {
    release = resolve;
  });
  let delay = false;
  const pending = new Set<() => void>();
  const delayed = {
    ...model,
    subscribe: (fn: () => void) =>
      model.subscribe(() => {
        if (delay) pending.add(fn);
        else fn();
      }),
    registerView: ((hooks) =>
      register(
        hooks && {
          ...hooks,
          async prepare(snapshot, signal) {
            const frame = await hooks.prepare(snapshot, signal);
            await preparing;
            return frame;
          },
        },
      )) as typeof register,
  };
  const first = render(
    <PretableSurface
      {...props}
      remoteModel={model}
      remoteSummaries={["filtered"]}
    />,
  );
  const second = render(
    <PretableSurface
      {...props}
      remoteLoadedCsv
      saveFile={save}
      remoteModel={delayed}
      remoteSummaries={["all"]}
    />,
  );
  await tick();
  const slow = within(second.container);
  fireEvent.click(slow.getByText("20"));
  await change();
  expect(pull.mock.calls[0]![0].scopes).toEqual(["filtered", "all"]);
  expect(within(first.container).getByText("20")).toBeVisible();
  expect(slow.getByText("115")).toBeVisible();
  delay = true;
  release();
  await tick();
  expect(within(first.container).getByText("25")).toBeVisible();
  expect(slow.getByText("20")).toBeVisible();
  expect(slow.getByText("Export loaded rows")).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  const setData = vi.fn();
  fireEvent.copy(slow.getByText("20"), { clipboardData: { setData } });
  fireEvent.click(slow.getByText("Export loaded rows"));
  expect(setData).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
  await checkpoint("B");
  await change("B", "C");
  await tick(1000);
  expect(pull).toHaveBeenCalledTimes(1);
  delay = false;
  act(() => {
    for (const notify of pending) notify();
  });
  await tick();
  expect(pull).toHaveBeenCalledTimes(2);
  expect(slow.getByText("125")).toBeVisible();
  expect(slow.getByText("Export loaded rows")).not.toHaveAttribute(
    "aria-disabled",
    "true",
  );
});

it.each(["present", "refresh", "detach", "dispose"])(
  "conceals stalled content while keeping retirement credit until %s",
  async (finish) => {
    const { model, start, change, checkpoint, pull } = liveFixture();
    await start();
    let delayed = false;
    const waiting = new Set<() => void>();
    const stuck = {
      ...model,
      subscribe: (fn: () => void) =>
        model.subscribe(() => {
          if (!delayed) fn();
          else waiting.add(fn);
        }),
    };
    const root = render(
      <PretableSurface
        {...props}
        remoteModel={stuck}
        remoteSummaries={["filtered"]}
        remoteLoadedCsv
      />,
    );
    await tick();
    const old = screen.getByText("20");
    const exportAction = button("Export loaded rows");
    const baseline = model.getDiagnostics().ingressBytes;
    delayed = true;
    await change();
    await checkpoint("B");
    await change("B", "C");
    const charged = model.getDiagnostics().ingressBytes;
    expect(charged).toBeGreaterThan(baseline);
    expect(old).toBeVisible();
    await tick(30_000);
    expect(model.liveValues?.getSnapshot().recovery).toBe("unavailable");
    expect(pull).toHaveBeenCalledTimes(1);
    expect(model.getDiagnostics().ingressBytes).toBe(charged);
    expect(old).not.toBeVisible();
    expect(exportAction).not.toBeVisible();
    expect(screen.queryByRole("treegrid")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Export loaded rows" }),
    ).toBeNull();
    if (finish === "refresh") {
      void model.refresh();
      await tick();
      expect(model.getDiagnostics().ingressBytes).toBeGreaterThan(baseline);
    }
    if (finish === "dispose") model.dispose();
    else if (finish === "detach") root.unmount();
    else {
      delayed = false;
      act(() => {
        for (const notify of waiting) notify();
      });
    }
    await tick();
    expect(model.getDiagnostics().ingressBytes).toBe(
      finish === "dispose" ? 0 : baseline,
    );
    if (finish === "present") expect(screen.getByText("25")).toBeVisible();
    if (finish === "refresh") expect(screen.getByText("20")).toBeVisible();
    expect(pull).toHaveBeenCalledTimes(1);
  },
);

it("coalesces a paused burst and keeps copy feedback while updating directly from A to C", async () => {
  const { model, start, change, pull } = liveFixture();
  await start();
  render(
    <PretableSurface
      {...props}
      remoteModel={model}
      remoteSummaries={["all"]}
    />,
  );
  await tick();
  fireEvent.click(button("Pause"));
  fireEvent.click(screen.getByText("10"));
  fireEvent.click(screen.getByText("20"), { shiftKey: true });
  const setData = vi.fn();
  fireEvent.copy(viewport(), { clipboardData: { setData } });
  expect(setData).toHaveBeenCalledWith("text/plain", "10\n20");
  await change();
  await change("B", "C");
  expect(status()).toHaveTextContent(/Paused.*Updates available.*Copied/);
  expect(pull).not.toHaveBeenCalled();
  expect(screen.getByText("115")).toBeVisible();
  fireEvent.click(button("Resume"));
  await tick();
  expect(pull).toHaveBeenCalledTimes(1);
  expect(pull.mock.calls[0]![0].target.cursor).toBe("C");
  expect(screen.getByText("125")).toBeVisible();
  expect(status()).toHaveTextContent(
    "Cell range cleared because values were updated",
  );
});

it("refuses only the oversized owner's viewport while a second view remains usable", async () => {
  const { model, start } = liveFixture(128, 1);
  await start();
  const large = render(
    <PretableSurface {...props} remoteModel={model} viewportHeight={2800} />,
  );
  const small = render(
    <PretableSurface {...props} remoteModel={model} viewportHeight={30} />,
  );
  await tick();
  expect(within(large.container).getByText("View limit reached")).toBeVisible();
  expect(within(small.container).queryByText("View limit reached")).toBeNull();
  const view = within(small.container);
  fireEvent.click(view.getByText("10"));
  fireEvent.keyDown(view.getByText("10"), { key: "ArrowDown" });
  await tick();
  expect(view.getByText("20")).toHaveFocus();
});

it("keeps newer input when a completed layout has to be prepared again locally", async () => {
  const { model, start, change, pull } = liveFixture(5);
  await start();
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  const register = model.registerView!;
  const prepare = vi.fn();
  const wrapped = {
    ...model,
    registerView: ((hooks) =>
      register(
        hooks && {
          ...hooks,
          async prepare(snapshot, signal) {
            prepare();
            const frame = await hooks.prepare(snapshot, signal);
            await hold;
            return frame;
          },
        },
      )) as typeof register,
  };
  render(<PretableSurface {...props} overscan={2} remoteModel={wrapped} />);
  await tick();
  fireEvent.click(screen.getByLabelText("Select row 1"));
  await change();
  expect(prepare).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByLabelText("Select row 1"));
  fireEvent.click(screen.getByLabelText("Select row 2"));
  fireEvent.click(screen.getByText("20"));
  fireEvent.scroll(viewport(), { target: { scrollTop: 38 } });
  release();
  await tick();
  expect(pull).toHaveBeenCalledTimes(1);
  expect(prepare).toHaveBeenCalledTimes(2);
  expect(screen.getByLabelText("Select row 2")).toBeChecked();
  expect(screen.getByLabelText("Select row 1")).not.toBeChecked();
  expect(screen.getByText("25")).toHaveFocus();
  expect(viewport().scrollTop).toBe(38);
});

it("does not offer Pause if the provider cannot pull, and never hides a watch-only notice", async () => {
  const { provider, query, change, started } = liveFixture();
  const watchOnly = { ...provider, liveValues: undefined };
  render(
    <PretableSurface
      {...props}
      remoteProvider={watchOnly}
      remoteQuery={query}
      remoteOptions={{ notifications: true, liveValues: true }}
    />,
  );
  await tick();
  expect(started).toHaveBeenCalledTimes(1);
  expect(status()).toHaveTextContent("Live updates unavailable");
  expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
  await change();
  expect(status()).toHaveTextContent("Updates available");
  expect(button("Refresh")).toBeEnabled();
});

it("offers Refresh for a structural refusal while keeping selection, focus and copy on the authorized version", async () => {
  const { model, start, pull, change } = liveFixture();
  await start();
  pull.mockResolvedValueOnce({
    ok: true,
    value: { kind: "refused", reason: "structural" },
  });
  render(<PretableSurface {...props} remoteModel={model} />);
  await tick();
  const cell = screen.getByText("20");
  fireEvent.click(screen.getByText("10"));
  fireEvent.click(cell, { shiftKey: true });
  await change();
  expect(status()).toHaveTextContent(
    /order or grouping changed.*Refresh required/i,
  );
  expect(cell).toHaveFocus();
  expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
  const setData = vi.fn();
  fireEvent.copy(cell, { clipboardData: { setData } });
  expect(setData).toHaveBeenCalledWith("text/plain", "10\n20");
});

it("announces a sustained burst once while visual progress follows every successor", async () => {
  const { model, start, change, checkpoint } = liveFixture();
  await start();
  render(<PretableSurface {...props} remoteModel={model} />);
  await tick();
  const region = status();
  await change();
  expect(region).toHaveTextContent("Updating");
  const changed = vi.fn();
  const observer = new MutationObserver(changed);
  observer.observe(region, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  await checkpoint("B");
  await change("B", "C");
  await tick(1000);
  expect(screen.getByText("Checking for updates")).toBeVisible();
  expect(changed).not.toHaveBeenCalled();
  await checkpoint("C");
  await tick(2000);
  expect(region).toHaveTextContent(/^Live$/);
  observer.disconnect();
});

it("drops a range announcement when a later burst starts, including while paused", async () => {
  const { model, start, change, checkpoint } = liveFixture();
  await start();
  render(<PretableSurface {...props} remoteModel={model} />);
  await tick();
  fireEvent.click(screen.getByText("10"));
  fireEvent.click(screen.getByText("20"), { shiftKey: true });
  await change();
  expect(status()).toHaveTextContent("Cell range cleared");
  await checkpoint("B");
  fireEvent.click(button("Pause"));
  await change("B", "C");
  expect(status()).toHaveTextContent("Paused");
  expect(status()).not.toHaveTextContent("Cell range cleared");
});

it("acknowledges empty layouts and releases the attached owner on detach", async () => {
  const { model, start, change, checkpoint, pull } = liveFixture(0);
  await start();
  const view = render(
    <StrictMode>
      <PretableSurface {...props} remoteModel={model} />
    </StrictMode>,
  );
  await tick();
  expect(screen.getByText("No matching rows")).toBeVisible();
  await change();
  await checkpoint("B");
  await change("B", "C");
  await tick(1000);
  expect(pull).toHaveBeenCalledTimes(2);
  view.unmount();
  expect(model.getDiagnostics()).toMatchObject({
    listeners: 0,
    measurements: 0,
    selectedIds: 0,
  });
});

it("recovers to safe status after Retry has moved focus to the viewport", async () => {
  const { model, start, read } = liveFixture(4, 2);
  await start();
  read.mockResolvedValueOnce({
    ok: false,
    error: { code: "invalid-response" },
  });
  render(
    <PretableSurface {...props} viewportHeight={180} remoteModel={model} />,
  );
  await tick();
  const retry = button("Retry");
  retry.focus();
  read.mockResolvedValueOnce(denial);
  fireEvent.click(retry);
  expect(viewport()).toHaveFocus();
  await tick();
  expect(status()).toHaveFocus();
  expect(status()).toHaveTextContent(/^Access denied$/);
});

it("does not reread a range-clear announcement when a subsequent copy succeeds", async () => {
  const { model, start, change } = liveFixture();
  await start();
  render(<PretableSurface {...props} remoteModel={model} />);
  await tick();
  fireEvent.click(screen.getByText("10"));
  fireEvent.click(screen.getByText("20"), { shiftKey: true });
  await change();
  const announcement = screen.getByText(/Cell range cleared/);
  const changed = vi.fn();
  const observer = new MutationObserver(changed);
  observer.observe(announcement, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  fireEvent.copy(viewport(), { clipboardData: { setData: vi.fn() } });
  await tick();
  expect(status()).toHaveTextContent("Copied.");
  expect(changed).not.toHaveBeenCalled();
  observer.disconnect();
});

it("acknowledges live frames while the viewport has zero height and shows the latest frame when restored", async () => {
  const { model, start, change, checkpoint, pull } = liveFixture();
  await start();
  const grid = (height: number) => (
    <PretableSurface
      {...props}
      remoteModel={model}
      viewportHeight={height}
      remoteSummaries={["all"]}
    />
  );
  const view = render(grid(0));
  await tick();
  const baseline = model.getDiagnostics().ingressBytes;
  await change();
  await tick();
  expect(model.getDiagnostics().ingressBytes).toBe(baseline);
  expect(screen.getByText("120")).toBeVisible();
  expect(screen.queryByRole("gridcell")).toBeNull();
  await checkpoint("B");
  await change("B", "C");
  await tick(1000);
  expect(pull).toHaveBeenCalledTimes(2);
  expect(model.getDiagnostics().ingressBytes).toBe(baseline);
  view.rerender(grid(72));
  await tick();
  expect(screen.getByText("25")).toBeVisible();
  expect(screen.getByText("125")).toBeVisible();
});

it("clears range feedback at the listener ceiling without subscribing on presentation", async () => {
  const { model, start, change, checkpoint } = liveFixture();
  await start();
  render(<PretableSurface {...props} remoteModel={model} />);
  await tick();
  fireEvent.click(screen.getByText("10"));
  fireEvent.click(screen.getByText("20"), { shiftKey: true });
  const subscriptions = Array.from(
    { length: 256 - model.getDiagnostics().listeners },
    () => model.subscribe(() => {}),
  );
  expect(model.getDiagnostics().listeners).toBe(256);
  await change();
  expect(status()).toHaveTextContent("Cell range cleared");
  expect(model.getDiagnostics().listeners).toBe(256);
  await checkpoint("B");
  fireEvent.click(button("Pause"));
  await change("B", "C");
  expect(status()).not.toHaveTextContent("Cell range cleared");
  expect(screen.getByText("25")).toBeVisible();
  for (const unsubscribe of subscriptions) unsubscribe();
});

it("retries a refused view registration with its own summary and viewport demand", async () => {
  const { model, start, change, pull } = liveFixture();
  await start();
  const views = Array.from({ length: 256 }, () => model.registerView!());
  const headless = vi.spyOn(model, "retry");
  const root = render(
    <PretableSurface
      {...props}
      remoteModel={model}
      remoteSummaries={["all"]}
    />,
  );
  await tick();
  expect(screen.getByText("View limit reached")).toBeVisible();
  fireEvent.click(button("Retry"));
  expect(screen.getByText("View limit reached")).toBeVisible();
  views.pop()!.dispose();
  fireEvent.click(button("Retry"));
  await tick();
  expect(screen.queryByText("View limit reached")).toBeNull();
  expect(screen.getByText("20")).toBeVisible();
  expect(headless).not.toHaveBeenCalled();
  await change();
  expect(pull.mock.calls[0]![0].scopes).toEqual(["all"]);
  expect(screen.getByText("25")).toBeVisible();
  expect(screen.getByText("120")).toBeVisible();
  root.unmount();
  for (const view of views) view.dispose();
  expect(model.getDiagnostics().listeners).toBe(0);
});
