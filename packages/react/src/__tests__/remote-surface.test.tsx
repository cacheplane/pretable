// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
  act,
} from "@testing-library/react";
import { afterEach, it, expect, onTestFinished, vi } from "vitest";
import { createRemoteModel } from "@pretable/core";
import { PretableSurface, Pretable } from "../public_api";
import { fixture, remoteColumns } from "./remote-fixture";
afterEach(cleanup);
it("rejects mixed remote inputs and writers before any demand", () => {
  const { model, read } = fixture();
  for (const prop of [
    "model",
    "rows",
    "resultMeta",
    "processing",
    "onPaste",
    "onRowChange",
    "beforeRowChange",
    "history",
    "pivot",
    "onTelemetryChange",
    "remoteQuery",
  ]) {
    const mixed = {
      ariaLabel: "Orders",
      remoteModel: model,
      columns: remoteColumns,
      viewportHeight: 160,
      [prop]: vi.fn(),
    };
    expect(() => render(<PretableSurface {...mixed} />)).toThrow(/remote/i);
  }
  expect(read).not.toHaveBeenCalled();
  model.dispose();
});
it("reads formatted cells without calling column writers, even on edit gestures", async () => {
  const { model, query, read } = fixture();
  await model.setQuery(query);
  const fail = vi.fn(() => {
    throw new Error("editor invoked");
  });
  const columns = [
    {
      ...remoteColumns[0],
      editable: fail,
      validate: fail,
      parseEditValue: fail,
      formatEditValue: fail,
      renderEditor: fail,
      setValue: fail,
      numberFormat: { minimumFractionDigits: 2 },
    },
  ] as const;
  const { unmount } = render(
    <PretableSurface
      ariaLabel="Orders"
      remoteModel={model}
      columns={columns}
      viewportHeight={160}
      locale="en"
    />,
  );
  const cell = await screen.findByText("42.00");
  expect(screen.getByRole("treegrid")).toHaveAttribute("aria-readonly", "true");
  fireEvent.doubleClick(cell);
  fireEvent.keyDown(cell, { key: "F2" });
  fireEvent.paste(cell);
  expect(fail).not.toHaveBeenCalled();
  expect(read).toHaveBeenCalledTimes(1);
  unmount();
  expect(model.getStatus().state).toBe("ready");
  model.dispose();
});
it("uses a managed provider in the drop-in and shows only resident records", async () => {
  const { provider, query, model } = fixture(false, 1000000);
  render(
    <Pretable
      ariaLabel="Large"
      columns={remoteColumns}
      remoteProvider={provider}
      remoteQuery={query}
    />,
  );
  await screen.findByText("42");
  expect(screen.getByRole("treegrid")).toHaveAttribute(
    "aria-rowcount",
    "1000001",
  );
  expect(screen.getAllByRole("row").length).toBeLessThan(100);
  model.dispose();
});

it("keeps manual telemetry and remote provider demand independent when co-mounted", async () => {
  const { model, query, read } = fixture();
  await model.setQuery(query);
  const manual = vi.fn();
  const view = render(
    <>
      <PretableSurface
        ariaLabel="Remote"
        viewportHeight={180}
        remoteModel={model}
        columns={remoteColumns}
      />
      <PretableSurface
        ariaLabel="Manual"
        columns={[{ id: "name", widthPx: 120 }]}
        rows={[{ id: 1, name: "Ada" }]}
        viewportHeight={180}
        processing={{ sort: "external", filter: "external" }}
        resultMeta={{
          datasetKey: "local",
          window: { start: 0, hasMore: true },
          total: { kind: "exact", count: 40 },
        }}
        onTelemetryChange={manual}
      />
    </>,
  );
  await screen.findByText("42");
  expect(screen.getByText("Ada")).toBeInTheDocument();
  expect(manual).toHaveBeenCalled();
  expect(read).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(model.getDiagnostics()).toMatchObject({
    listeners: 0,
    measurements: 0,
  });
  model.dispose();
});
it("aligns group labels and server aggregates within the planned height", async () => {
  const { model, query, provider } = fixture(true, 1, 10, true);
  render(
    <PretableSurface
      ariaLabel="Groups"
      viewportHeight={150}
      remoteProvider={provider}
      remoteQuery={query}
      columns={remoteColumns}
    />,
  );
  const cell = await screen.findByText("85");
  expect(cell.closest('[role="row"]')).toHaveStyle({
    height: "36px",
    overflow: "hidden",
  });
  expect(screen.getByRole("button", { name: /Team 0/ })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  model.dispose();
});

it("exposes sibling positions, keeps collapsed selections and demands equal-size branch swaps", async () => {
  const { model, query, read } = fixture(true, 2);
  await model.setQuery(query);
  const view = render(
    <PretableSurface
      ariaLabel="Branches"
      remoteModel={model}
      columns={remoteColumns}
      viewportHeight={250}
    />,
  );
  const group = await screen.findByRole("button", { name: /Team 0/ });
  expect(group.isConnected).toBe(true);
  fireEvent.click(group);
  expect(model.getSnapshot().displayCount).toBe(4);
  const first = (await screen.findByText("42")).closest('[role="row"]')!;
  expect(first).toHaveAttribute("aria-level", "2");
  expect(first).toHaveAttribute("aria-posinset", "1");
  expect(first).toHaveAttribute("aria-setsize", "2");
  fireEvent.click(
    screen.getByRole("checkbox", { name: "Select loaded rows in this view" }),
  );
  expect(model.getDiagnostics().selectedIds).toBe(2);
  const groups = Array.from(model.getSnapshot().loadedEntries()).filter(
    (e) => e.node.kind === "group",
  );
  act(() => {
    model.setExpanded(String(groups[0]!.node.id), false);
    model.setExpanded(String(groups[1]!.node.id), true);
  });
  await screen.findByText("44");
  expect(read).toHaveBeenCalledTimes(3);
  expect(screen.getByText(/2 selected.*0 loaded/)).toBeInTheDocument();
  expect(
    screen.getByRole("checkbox", { name: "Select loaded rows in this view" }),
  ).not.toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
  expect(model.getDiagnostics().selectedIds).toBe(0);
  view.unmount();
  model.dispose();
});

it("deduplicates failed ranges without exposing records, then retries explicitly", async () => {
  const { model, query, read } = fixture(true, 1);
  await model.setQuery(query);
  read.mockResolvedValueOnce({ ok: false, error: { code: "timeout" } });
  const view = render(
    <PretableSurface
      ariaLabel="Failed"
      remoteModel={model}
      columns={remoteColumns}
      viewportHeight={240}
    />,
  );
  fireEvent.click(await screen.findByRole("button", { name: /Team 0/ }));
  await waitFor(() =>
    expect(screen.getAllByText("Could not load")).toHaveLength(2),
  );
  const retry = screen.getByRole("button", { name: "Retry" });
  const status = retry.closest('[role="row"]')!;
  expect(status).toHaveAttribute("aria-rowindex", "3");
  expect(status).not.toHaveAttribute("aria-selected");
  expect(status.querySelector("input")).toBeNull();
  fireEvent.click(retry);
  await screen.findByText("42");
  view.unmount();
  model.dispose();
});

async function failedSurface(scope: "root" | "child") {
  const { model, provider, query, read } = fixture(true, 1);
  onTestFinished(() => model.dispose());
  const failure = { ok: false, error: { code: "timeout" } } as const;
  if (scope === "root")
    vi.spyOn(provider, "open").mockResolvedValueOnce(failure);
  await model.setQuery(query);
  const view = render(
    <>
      <PretableSurface
        ariaLabel="Teams"
        remoteModel={model}
        columns={remoteColumns}
        viewportHeight={240}
      />
      <button>Leave</button>
    </>,
  );
  const viewport = view.container.querySelector<HTMLElement>(
    "[data-pretable-scroll-viewport]",
  )!;
  if (scope === "child") {
    await screen.findByRole("button", { name: /Team 0/ });
    read.mockResolvedValueOnce(failure);
    viewport.focus();
    fireEvent.keyDown(viewport, { key: "ArrowDown" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
  }
  const retry = await screen.findByRole("button", { name: "Retry" });
  if (scope === "child") {
    expect(viewport).toHaveFocus();
    fireEvent.keyDown(viewport, { key: "Tab" });
  }
  const recovered = () =>
    scope === "root"
      ? screen.findByRole("button", { name: /Team 0/ })
      : screen.findByText("42");
  return { viewport, retry, leave: screen.getByText("Leave"), recovered };
}

it.each(["root", "child"] as const)(
  "moves focus to the viewport before removing the focused %s Retry",
  async (scope) => {
    const { viewport, retry, recovered } = await failedSurface(scope);
    act(() => retry.focus());
    const onFocus = vi.fn(() => retry.isConnected);
    viewport.addEventListener("focus", onFocus);
    fireEvent.click(retry);
    expect(onFocus).toHaveReturnedWith(true);
    expect(viewport).toHaveFocus();
    await recovered();
    expect(retry).not.toBeInTheDocument();
    expect(viewport).toHaveFocus();
  },
);

it.each(["root", "child"] as const)(
  "does not reclaim focus after Tab leaves the viewport during %s Retry",
  async (scope) => {
    const { viewport, retry, leave, recovered } = await failedSurface(scope);
    act(() => retry.focus());
    fireEvent.click(retry);
    expect(viewport).toHaveFocus();
    expect(fireEvent.keyDown(viewport, { key: "Tab" })).toBe(true);
    act(() => leave.focus());
    await recovered();
    expect(leave).toHaveFocus();
  },
);

it.each(["root", "child"] as const)(
  "preserves outside focus when a pointer activates an unfocused %s Retry",
  async (scope) => {
    const { retry, leave, recovered } = await failedSurface(scope);
    act(() => leave.focus());
    fireEvent.click(retry, { detail: 1 });
    expect(leave).toHaveFocus();
    await recovered();
    expect(leave).toHaveFocus();
  },
);

it("discards cell coordinates on field replacement while retaining row IDs", async () => {
  const { model, query } = fixture();
  await model.setQuery(query);
  const grid = (id: string) => (
    <PretableSurface
      ariaLabel="Fields"
      viewportHeight={250}
      remoteModel={model}
      columns={[{ ...remoteColumns[0], id }]}
    />
  );
  const view = render(grid("amount"));
  const first = await screen.findByText("42");
  fireEvent.click(first);
  fireEvent.keyDown(first, { key: " " });
  fireEvent.keyDown(first, { key: "ArrowDown", shiftKey: true });
  expect(model.getDiagnostics()).toMatchObject({
    cellRanges: 1,
    selectedIds: 1,
  });
  view.rerender(grid("price"));
  expect(model.getDiagnostics()).toMatchObject({
    cellRanges: 0,
    selectedIds: 1,
  });
  expect(screen.getByRole("status")).toHaveTextContent(/range cleared/i);
  expect(screen.getByText("43")).not.toHaveFocus();
  view.unmount();
  model.dispose();
});

it("explains stale gaps and announces the selection reset on failed Refresh", async () => {
  const { model, query, provider } = fixture(false, 20, 1);
  await model.setQuery(query);
  vi.spyOn(provider, "open").mockResolvedValueOnce({
    ok: false,
    error: { code: "timeout" },
  });
  const view = render(
    <PretableSurface
      ariaLabel="Fields"
      viewportHeight={36}
      overscan={0}
      remoteModel={model}
      columns={remoteColumns}
    />,
  );
  await act(async () => {
    await Promise.resolve();
  });
  fireEvent.click(
    await screen.findByRole("checkbox", { name: "Select row 1" }),
  );
  expect(model.getDiagnostics().selectedIds).toBe(1);
  await act(async () => {
    await model.refresh();
  });
  expect(screen.getByRole("status")).toHaveTextContent(/selection cleared/i);
  fireEvent.scroll(
    view.container.querySelector("[data-pretable-scroll-viewport]")!,
    { target: { scrollTop: 360 } },
  );
  expect(
    (await screen.findAllByText(/refresh to load/i)).length,
  ).toBeGreaterThan(0);
  view.unmount();
  model.dispose();
});

it("copies the focused cell and a loaded rectangle and exports only the requested subset without fetching", async () => {
  const { model, query, read } = fixture();
  await model.setQuery(query);
  const saveFile = vi.fn();
  const view = render(
    <PretableSurface
      ariaLabel="Sales"
      remoteLoadedCsv
      saveFile={saveFile}
      viewportHeight={150}
      columns={remoteColumns}
      remoteModel={model}
    />,
  );
  await act(async () => {
    await Promise.resolve();
  });
  const first = await screen.findByText("42");
  const viewport = first.closest("[data-pretable-scroll-viewport]")!;
  fireEvent.click(first);
  const clipboardData = { setData: vi.fn() };
  fireEvent.copy(first, { clipboardData });
  expect(clipboardData.setData).toHaveBeenCalledWith("text/plain", "42");
  fireEvent.keyDown(first, { key: "ArrowDown", shiftKey: true });
  fireEvent.copy(document.activeElement!, { clipboardData });
  expect(clipboardData.setData).toHaveBeenCalledWith(
    "text/plain",
    expect.stringMatching(/^42\r?\n43$/),
  );
  // Firefox fires copy at the body when the focused element is not a text field.
  expect(viewport.contains(document.activeElement)).toBe(true);
  clipboardData.setData.mockClear();
  expect(fireEvent.copy(document.body, { clipboardData })).toBe(false);
  expect(clipboardData.setData).toHaveBeenCalledWith(
    "text/plain",
    expect.stringMatching(/^42\r?\n43$/),
  );
  // Text selected elsewhere is what the reader is copying, whatever has focus.
  const prose = document.body.appendChild(document.createElement("p"));
  prose.textContent = "Selected text";
  document.getSelection()!.selectAllChildren(prose);
  clipboardData.setData.mockClear();
  expect(fireEvent.copy(prose, { clipboardData })).toBe(true);
  expect(clipboardData.setData).not.toHaveBeenCalled();
  document.getSelection()!.removeAllRanges();
  // So is what a field outside the grid holds.
  const focusedCell = document.activeElement as HTMLElement;
  const field = document.body.appendChild(document.createElement("input"));
  act(() => field.focus());
  expect(fireEvent.copy(field, { clipboardData })).toBe(true);
  expect(clipboardData.setData).not.toHaveBeenCalled();
  act(() => focusedCell.focus());
  prose.remove();
  field.remove();
  const selected = screen.getByRole("button", {
    name: "Export loaded selected rows",
  });
  fireEvent.click(selected);
  expect(saveFile).not.toHaveBeenCalled();
  expect(screen.getByRole("status")).toHaveTextContent(/no loaded selected/i);
  fireEvent.click(screen.getByRole("checkbox", { name: "Select row 2" }));
  fireEvent.click(selected);
  expect(saveFile).toHaveBeenCalledWith(
    expect.objectContaining({
      rowCount: 1,
      text: expect.stringContaining("43"),
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Export loaded rows" }));
  expect(saveFile).toHaveBeenLastCalledWith(
    expect.objectContaining({ rowCount: 3 }),
  );
  expect(read).toHaveBeenCalledTimes(1);
  view.unmount();
  model.dispose();
});

it("keeps the accepted aggregate against its original column during failed query replacement", async () => {
  const { provider, model, query } = fixture(true, 1, 10, true);
  const grid = (remoteQuery: typeof query) => (
    <PretableSurface
      ariaLabel="Teams"
      columns={remoteColumns}
      remoteProvider={provider}
      remoteQuery={remoteQuery}
      viewportHeight={150}
    />
  );
  const view = render(grid(query));
  await screen.findByText("85");
  vi.spyOn(provider, "open").mockResolvedValueOnce({
    ok: false,
    error: { code: "timeout" },
  });
  view.rerender(grid({ ...query, aggregates: [] }));
  await waitFor(() =>
    expect(screen.getByRole("status")).toHaveTextContent(/refresh failed/i),
  );
  expect(screen.getByText("85")).toBeInTheDocument();
  view.unmount();
  model.dispose();
});

it.each(["copy", "csv"])(
  "checks an external model deadline on %s even with no other reads",
  async (action) => {
    const { provider, model: original, query } = fixture();
    original.dispose();
    let expired = false;
    const now = Date.now();
    const model = createRemoteModel(provider, {
      now: () => now + (expired ? 200000 : 0),
    });
    const open = provider.open;
    provider.open = async (...args) => {
      const result = await open(...args);
      return result.ok
        ? {
            ok: true,
            value: { ...result.value, expiresAt: Date.now() + 100000 },
          }
        : result;
    };

    const saveFile = vi.fn();
    try {
      await model.setQuery(query);
      const view = render(
        <PretableSurface
          ariaLabel="Idle"
          remoteLoadedCsv
          saveFile={saveFile}
          columns={remoteColumns}
          remoteModel={model}
          viewportHeight={200}
        />,
      );
      const first = await screen.findByText("42");
      fireEvent.click(first);
      const clipboardData = { setData: vi.fn() };
      expired = true;
      if (action === "copy") fireEvent.copy(first, { clipboardData });
      else
        fireEvent.click(
          screen.getByRole("button", { name: "Export loaded rows" }),
        );
      expect(model.getStatus().state).toBe("stale");
      expect(saveFile).not.toHaveBeenCalled();
      expect(clipboardData.setData).not.toHaveBeenCalled();
      view.unmount();
    } finally {
      model.dispose();
    }
  },
);
