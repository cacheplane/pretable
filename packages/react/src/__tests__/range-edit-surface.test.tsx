import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { StrictMode, Suspense } from "react";
import { afterEach, expect, test, vi } from "vitest";
import {
  createColumnHelper,
  createLocalRowModel,
  createModelHistory,
  createRowsHistory,
  type PretableHistoryBatch,
} from "@pretable/core";
import { createExcelExport } from "../excel";
import { PretableSurface, type PretableSurfaceGrid } from "../pretable-surface";
import { Pretable } from "../pretable";

afterEach(cleanup);
const rows = [1, 2, 3, 4, 5].map((id) => ({
  id,
  status: "Pending",
  amount: id === 1 ? 100 : id === 5 ? 0 : 20,
}));
type Row = (typeof rows)[number];
const column = createColumnHelper<Row>();
const amount = column.accessor("amount", { type: "number", aggregate: "sum" });
const columns = [
  column.accessor("status", { type: "text", editable: true, header: "Status" }),
  amount,
] as const;
const config = { owner: "local", policy: "allow-all" } as const;
const rangeEdit = {
  coverage: "complete",
  columnIds: ["status"],
  generation: 1,
} as const;
const props = {
  ariaLabel: "Orders",
  viewportHeight: 250,
  toolPanel: false,
  rangeEdit,
} as const;
const selection = {
  ranges: [
    {
      startRowId: 2,
      endRowId: 4,
      startColumnId: "status" as const,
      endColumnId: "status" as const,
    },
  ],
  anchor: { rowId: 2, columnId: "status" as const },
};
const state = { selection };
const moved = {
  selection: {
    anchor: { rowId: 1, columnId: "status" as const },
    ranges: [{ ...selection.ranges[0]!, startRowId: 1, endRowId: 2 }],
  },
};
const action = () => screen.getByRole("button", { name: "Apply to selection" });
const apply = () => screen.getByRole("button", { name: "Apply" });
async function open() {
  fireEvent.click(action());
  const dialog = screen.getByRole("dialog", { name: "Apply to selection" });
  const field = await within(dialog).findByRole("textbox");
  expect(field).toHaveFocus();
  return field;
}
async function submit(
  value = "Ready",
  outcome: "commit" | "review" = "commit",
) {
  fireEvent.change(await open(), { target: { value } });
  fireEvent.click(apply());
  // Validation may yield to a new task even for small selections.
  if (outcome === "commit")
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}
function local() {
  const model = createLocalRowModel({ rows, columns });
  const history = createModelHistory(model, config);
  return { history, model };
}
test("omits the opt-in, explains ineligible ranges and requires guarded history", () => {
  const shared = { ...props, ...local() };
  const view = render(<PretableSurface {...shared} rangeEdit={undefined} />);
  expect(screen.queryByText("Apply to selection")).toBeNull();
  view.rerender(<PretableSurface {...shared} />);
  expect(action()).toHaveAttribute("aria-disabled", "true");
  expect(action()).toHaveAccessibleDescription(/select/i);
  fireEvent.click(action());
  expect(screen.queryByRole("dialog")).toBeNull();
  view.rerender(<PretableSurface {...shared} state={state} />);
  expect(action()).toHaveAttribute("aria-disabled", "false");
  expect(() =>
    render(
      <PretableSurface
        {...({ ...shared, history: undefined } as unknown as typeof shared)}
      />,
    ),
  ).toThrow(/rangeEdit/);
});

test("outlines only the accepted cell range even when other rows are checked", () => {
  const { container } = render(
    <PretableSurface
      {...props}
      {...local()}
      state={state}
      rowSelectionColumn={{ enabled: true }}
    />,
  );
  for (const id of [3, 5])
    fireEvent.click(
      container.querySelector(
        `[data-pretable-row-id="${id}"] button[data-pretable-row-select]`,
      )!,
    );
  const cells = screen
    .getAllByText("Pending")
    .map((node) => node.closest('[role="gridcell"]')!);
  expect(cells[4]).toHaveAttribute("aria-selected", "true");
  expect(
    cells.map((cell) => cell.getAttribute("data-pretable-range-edge")),
  ).toEqual([null, "start", "middle", "end", null]);
});

test("reviews only accepted ranges and cancels without submitting or remounting", async () => {
  const shared = { ...props, ...local() };
  const view = render(
    <StrictMode>
      <PretableSurface {...shared} state={state} />
    </StrictMode>,
  );
  const grid = screen.getByRole("grid");
  const cell = screen.getAllByRole("gridcell")[2]!;
  fireEvent.click(cell);
  const field = await open();
  expect(screen.getByRole("dialog")).toHaveAccessibleDescription(
    /3.*Status|Status.*3/,
  );
  expect(field).toHaveValue("Pending");
  expect(apply()).toBeDisabled();
  fireEvent.change(field, { target: { value: "Ready" } });
  expect(field).toHaveAccessibleDescription(
    "One Undo restores the original values.",
  );
  fireEvent.keyDown(field, { key: "Enter" });
  fireEvent.keyDown(field, { key: "Escape", isComposing: true });
  expect(field).toHaveFocus();
  fireEvent.keyDown(field, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(grid).toBe(screen.getByRole("grid"));
  expect(cell).toHaveFocus();
  expect(shared.history.getSnapshot().pending).toBeUndefined();
  expect(shared.history.getSnapshot().undoCount).toBe(0);
  view.unmount();
});

test("publishes model edits once, focuses the surviving successor, restores on undo and clears on redo", async () => {
  const { model, history } = local();
  await model.setQuery({
    filters: [{ columnId: "status", operator: "equals", value: "Pending" }],
    sort: [],
    rowGroups: [],
  }).finished;
  const changed = vi.fn();
  const generic = vi.fn(() => "generic");
  render(
    <Pretable
      {...props}
      model={model}
      history={history}
      onSelectionChange={changed}
      messages={{ historyAnnouncement: generic }}
      summaries={{
        filtered: { authority: "engine" },
        all: { authority: "engine" },
      }}
    />,
  );
  await waitFor(() => expect(screen.getAllByText("160")).toHaveLength(2));
  const cells = screen.getAllByRole("gridcell");
  fireEvent.click(cells[2]!);
  fireEvent.keyDown(cells[2]!, { key: "ArrowDown", shiftKey: true });
  fireEvent.keyDown(cells[4]!, { key: "ArrowDown", shiftKey: true });
  await submit();
  await screen.findByText("3 cells changed");
  expect(generic).not.toHaveBeenCalled();
  expect(model.getState().snapshot.visibleDataRowCount).toBe(2);
  expect(screen.getAllByRole("gridcell")[2]).toHaveFocus();
  expect(changed).toHaveBeenLastCalledWith(
    expect.objectContaining({ ranges: [] }),
  );
  expect(action()).toHaveAttribute("aria-disabled", "true");
  await act(async () => {
    await history.undo();
  });
  expect(action()).toHaveAttribute("aria-disabled", "false");
  expect(screen.getAllByRole("gridcell")[2]).toHaveFocus();
  const redo = screen.getByRole("button", { name: "Redo edit" });
  redo.focus();
  await act(async () => {
    fireEvent.click(redo);
  });
  expect(redo).toHaveFocus();
  expect(action()).toHaveAttribute("aria-disabled", "true");
  expect(model.getState().snapshot.visibleDataRowCount).toBe(2);
});

test("waits for all confirmed rows before publishing mixed normalized changes or enabling commands", async () => {
  const source = new Map(rows.map((row) => [row.id, row]));
  source.set(2, { ...rows[1]!, status: "READY" });
  const read = () => Array.from(source.values());
  const swap = ({ rows }: PretableHistoryBatch<Row, number>) => {
    for (const change of rows) source.set(change.rowId, change.row);
    return true;
  };
  const history = createRowsHistory<Row, number>({
    ...config,
    getRow: (id) => source.get(id),
    getRowId: (row) => row.id,
    compareAndSwap: swap,
    compareAndSwapRange: (batch) => batch.isCurrent() && swap(batch),
    normalize: ({ fields }) =>
      fields.map((f) => ({ ...f, after: { present: true, value: "READY" } })),
  });
  const scope = {
    sourceId: "orders",
    coverage: "complete",
    generation: 1,
    views: ["table"],
    fields: ["status", "amount"],
  } as const;
  const excelExport = createExcelExport({
    sourceId: scope.sourceId,
    scope: { getSnapshot: () => scope, subscribe: () => () => {} },
    createWorker() {
      throw new Error("preview only");
    },
  });
  let handle!: PretableSurfaceGrid<Row, number, typeof columns>;
  const saveFile = vi.fn();
  const shared = {
    ...props,
    history,
    columns,
    state,
    rows: read(),
    saveFile,
    excelExport,
    find: {
      coverage: "complete",
      generation: 1,
      columns: [{ id: "status", source: "display" }],
    },
    selectionStatistics: {
      coverage: "complete",
      generation: 1,
      columns: ["status"],
    },
    summaries: { all: { authority: "engine" } },
    onGridReady: (grid: typeof handle) => {
      handle = grid;
    },
  } as const;
  const view = render(<PretableSurface {...shared} />);
  const stats = screen.getByRole("region", { name: "Selection statistics" });
  await waitFor(() => expect(stats).toHaveTextContent("3 cells"));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  const search = screen.getByRole("textbox", { name: "Find in Orders" });
  fireEvent.change(search, { target: { value: "Pending" } });
  await screen.findByText("1 of 4");
  const field = await open();
  expect(field).toHaveValue("");
  expect(field).toHaveAttribute("placeholder", "Mixed values");
  expect(apply()).toBeDisabled();
  fireEvent.change(field, { target: { value: "ready" } });
  fireEvent.click(apply());
  await waitFor(() => expect(history.getSnapshot().undoCount).toBe(1));
  expect(screen.queryByText(/changed|Edit saved/)).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(stats).not.toHaveTextContent("3 cells");
  expect(screen.queryByText("1 of 4")).toBeNull();
  expect(screen.queryByText("160")).toBeNull();
  act(() => {
    handle.exportCsv();
    expect(handle.openExcelExport()).toBe("unavailable");
  });
  expect(saveFile).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Undo edit" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  view.rerender(<PretableSurface {...shared} rows={[...shared.rows]} />);
  expect(screen.queryByText("2 cells changed")).toBeNull();
  view.rerender(<PretableSurface {...shared} rows={read()} />);
  await screen.findByText("2 cells changed");
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Find in Orders" }), {
    target: { value: "Pending" },
  });
  await screen.findByText("1 of 2");
  await waitFor(() => expect(stats).toHaveTextContent("3 cells"));
  expect(screen.getByText("160")).toBeVisible();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test.each(["cancel", "revoke", "selection", "query"] as const)(
  "retires hung checks on %s without writing or announcing stale values",
  async (reason) => {
    let release!: (value: true) => void;
    const validate = vi.fn(
      () =>
        new Promise<true>((resolve) => {
          release = resolve;
        }),
    );
    const model = createLocalRowModel({
      rows,
      columns: [
        column.accessor("status", { type: "text", editable: true, validate }),
        amount,
      ] as const,
    });
    const history = createModelHistory(model, config);
    const shared = { ...props, model, history, state };
    const view = render(<PretableSurface {...shared} />);
    await submit("private draft", "review");
    await waitFor(() => expect(validate).toHaveBeenCalledOnce());
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel).toHaveFocus();
    expect(screen.getByRole("dialog")).toHaveTextContent("Checking selection");
    if (reason === "cancel") fireEvent.click(cancel);
    if (reason === "revoke")
      view.rerender(
        <PretableSurface
          {...shared}
          rangeEdit={{ ...rangeEdit, generation: 2, columnIds: [] }}
        />,
      );
    if (reason === "selection")
      view.rerender(
        <PretableSurface
          {...shared}
          state={{ selection: { ...selection, anchor: null } }}
        />,
      );
    if (reason === "query")
      await act(async () => {
        await model.setQuery({
          sort: [{ columnId: "amount", direction: "asc" }],
          filters: [],
          rowGroups: [],
        }).finished;
      });
    expect(history.getSnapshot().pending).toBeUndefined();
    if (reason === "query" || reason === "selection") {
      const close = screen.getByRole("button", { name: "Close" });
      expect(close).toHaveFocus();
      fireEvent.click(close);
    }
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByDisplayValue("private draft")).toBeNull();
    if (reason === "revoke") {
      expect(action()).toHaveFocus();
      expect(history.getSnapshot().undoCount).toBe(0);
    }
    await act(async () => release(true));
    expect(history.getSnapshot().undoCount).toBe(0);
    expect(screen.queryByText(/changed|Edit saved/)).toBeNull();
  },
);

test("preserves correctable drafts, shows a single lock refusal and requires a fresh review", async () => {
  const model = createLocalRowModel({
    rows,
    columns: [
      column.accessor("status", {
        type: "text",
        editable: ({ row }) => row.id !== 3,
        validate: (value) => value === "Ready" || "private diagnostic",
      }),
      amount,
    ] as const,
  });
  const history = createModelHistory(model, config);
  const generic = vi.fn(() => "generic");
  const view = render(
    <PretableSurface
      {...props}
      state={state}
      model={model}
      history={history}
      messages={{ historyAnnouncement: generic }}
    />,
  );
  await submit("bad", "review");
  await screen.findByText(/Enter a valid value/);
  const input = screen.getByRole("textbox");
  expect(input).toHaveValue("bad");
  expect(input).toHaveFocus();
  expect(screen.getByRole("dialog")).toHaveTextContent("Enter a valid value");
  fireEvent.change(input, { target: { value: "Ready" } });
  fireEvent.click(apply());
  const close = await screen.findByRole("button", { name: "Close" });
  expect(screen.getByRole("dialog")).toHaveTextContent(
    "Row 3 is locked. No cells changed.",
  );
  expect(close).toHaveFocus();
  expect(view.container).not.toHaveTextContent("private diagnostic");
  expect(generic).not.toHaveBeenCalled();
  expect(history.getSnapshot().undoCount).toBe(0);
});

test("clears stale controlled endpoints when a stable sort puts an unrelated row between targets", async () => {
  const model = createLocalRowModel({
    rows: ["D", "A", "D", "B", "E"].map((status, i) => ({
      ...rows[i]!,
      status,
    })),
    columns,
  });
  await model.setQuery({
    sort: [{ columnId: "status", direction: "asc" }],
    filters: [],
    rowGroups: [],
  }).finished;
  const history = createModelHistory(model, config);
  const changed = vi.fn();
  const copyToClipboard = vi.fn();
  const view = render(
    <PretableSurface
      {...props}
      model={model}
      history={history}
      state={state}
      onSelectionChange={changed}
      copyToClipboard={copyToClipboard}
    />,
  );
  await submit("D");
  await screen.findByText("2 cells changed");
  expect(changed).toHaveBeenLastCalledWith({ anchor: null, ranges: [] });
  expect(action()).toHaveAttribute("aria-disabled", "true");
  expect(screen.getAllByRole("gridcell")[4]).not.toHaveAttribute(
    "aria-selected",
    "true",
  );
  for (const candidate of [
    { ...selection, anchor: null },
    {
      anchor: null,
      ranges: [{ ...selection.ranges[0]!, startRowId: 4, endRowId: 2 }],
    },
  ]) {
    view.rerender(
      <PretableSurface
        {...props}
        model={model}
        history={history}
        state={{ selection: candidate }}
        onSelectionChange={changed}
        copyToClipboard={copyToClipboard}
      />,
    );
    expect(action()).toHaveAttribute("aria-disabled", "true");
  }
  const grid = screen.getByRole("grid");
  fireEvent.keyDown(grid, { key: "c", ctrlKey: true });
  fireEvent.paste(grid, { clipboardData: { getData: () => "SECRET" } });
  await act(async () => {});
  expect(copyToClipboard).not.toHaveBeenCalled();
  expect(history.getSnapshot().undoCount).toBe(1);
  expect(screen.queryByText("SECRET")).toBeNull();
});

test("never passes reviewed identities to a replacement scope's message formatter", async () => {
  const shared = { ...props, ...local(), state };
  const view = render(<PretableSurface {...shared} />);
  await open();
  const replacement = vi.fn(() => "Replacement");
  view.rerender(
    <PretableSurface
      {...shared}
      messages={{ rangeEditLabel: replacement }}
      rangeEdit={{ ...rangeEdit, generation: 2, columnIds: [] }}
    />,
  );
  expect(replacement).not.toHaveBeenCalledWith(
    expect.objectContaining({ firstId: 2 }),
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(shared.history.getSnapshot().pending).toBeUndefined();
});

test("releases the lease and purges drafts when a table becomes partial", async () => {
  const shared = { ...props, ...local(), state };
  const view = render(<PretableSurface {...shared} />);
  fireEvent.change(await open(), { target: { value: "private draft" } });
  view.rerender(
    <PretableSurface
      {...shared}
      summaries={{ all: { authority: "engine", completeness: "partial" } }}
    />,
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText("Apply to selection")).toBeNull();
  expect(shared.history.getSnapshot().pending).toBeUndefined();
  view.rerender(<PretableSurface {...shared} />);
  expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(() =>
    expect(action()).toHaveAttribute("aria-disabled", "false"),
  );
  expect(await open()).toHaveValue("Pending");
});

test("does not invalidate an unrelated surface's live edit when one range grant changes", async () => {
  const shared = { ...props, ...local() };
  const show = (generation: number) => (
    <>
      <PretableSurface {...shared} rangeEdit={{ ...rangeEdit, generation }} />
      <PretableSurface {...shared} rangeEdit={undefined} />
    </>
  );
  const view = render(show(1));
  fireEvent.doubleClick(
    within(screen.getAllByRole("grid")[1]!).getAllByRole("gridcell")[0]!,
  );
  view.rerender(show(2));
  expect(shared.history.getSnapshot().pending).toBe("edit");
  expect(screen.getByRole("textbox")).toHaveValue("Pending");
});

test("routes replay to the originating range regardless of which shared toolbar runs undo", async () => {
  const shared = { ...props, ...local() };
  const changed = vi.fn();
  const generic = vi.fn(() => "generic");
  render(
    <>
      <PretableSurface
        {...shared}
        rangeEdit={undefined}
        messages={{ historyAnnouncement: generic }}
      />
      <PretableSurface {...shared} state={state} onSelectionChange={changed} />
    </>,
  );
  await submit();
  await screen.findByText("3 cells changed");
  changed.mockClear();
  await act(async () => {
    fireEvent.click(screen.getAllByRole("button", { name: "Undo edit" })[0]!);
  });
  expect(changed).toHaveBeenCalledOnce();
  expect(generic).not.toHaveBeenCalled();
});

test("keeps model replay ownership after navigation and releases it on scope change", async () => {
  const shared = { ...props, ...local() };
  const onSelectionChange = vi.fn();
  const onFocusChange = vi.fn();
  const sibling = vi.fn(() => "sibling");
  const show = (selected: typeof state, generation = 1) => (
    <>
      <PretableSurface
        {...shared}
        rangeEdit={undefined}
        messages={{ historyAnnouncement: sibling }}
      />
      <PretableSurface
        {...shared}
        state={selected}
        rangeEdit={{ ...rangeEdit, generation }}
        onSelectionChange={onSelectionChange}
        onFocusChange={onFocusChange}
      />
    </>
  );
  const view = render(show(state));
  await submit();
  await screen.findByText("3 cells changed");
  view.rerender(show(moved));
  onFocusChange.mockClear();
  onSelectionChange.mockClear();
  await act(async () => {
    await shared.history.undo();
  });
  await screen.findByText("Undid edit");
  expect(sibling).not.toHaveBeenCalled();
  expect(onSelectionChange).not.toHaveBeenCalled();
  expect(onFocusChange).not.toHaveBeenCalled();
  view.rerender(show(moved, 2));
  expect(screen.queryByText("Undid edit")).toBeNull();
  await act(async () => {
    fireEvent.click(screen.getAllByRole("button", { name: "Redo edit" })[0]!);
  });
  expect(sibling).toHaveBeenCalledOnce();
});

function rowsStore(generation?: () => number) {
  const source = new Map(rows.map((row) => [row.id, row]));
  const swap = ({ rows }: PretableHistoryBatch<Row, number>) => {
    for (const change of rows) source.set(change.rowId, change.row);
    return true;
  };
  const history = createRowsHistory<Row, number>({
    ...config,
    policy: generation ? { generation, authorize: () => true } : "allow-all",
    getRow: (id) => source.get(id),
    getRowId: (row) => row.id,
    compareAndSwap: swap,
    compareAndSwapRange: (batch) => batch.isCurrent() && swap(batch),
  });
  return { source, history };
}

test("an external undo supersedes an unpublished rows edit without announcing the abandoned revision", async () => {
  const { source, history } = rowsStore();
  const shared = { ...props, columns, rows, state, history };
  const view = render(<PretableSurface {...shared} />);
  await submit();
  await act(async () => {
    await history.undo();
  });
  expect(screen.queryByText("3 cells changed")).toBeNull();
  expect(screen.queryByText("Undid edit")).toBeNull();
  view.rerender(<PretableSurface {...shared} rows={[...source.values()]} />);
  await screen.findByText("Undid edit");
  expect(screen.queryByText("3 cells changed")).toBeNull();
  expect(action()).toHaveAttribute("aria-disabled", "false");
});

test.each(["sequential", "overlapping", "eviction"])(
  "waits for older range edits on a second delayed Undo (%s)",
  async (mode) => {
    const { source, history } = rowsStore();
    const editAmount = async (amount: number) => {
      const lease = history.begin("edit")!;
      lease.capture(5);
      await lease.submit([
        { rowId: 5, columnId: "amount", changes: { amount } },
      ]);
    };
    if (mode === "eviction") for (let i = 1; i < 100; i++) await editAmount(i);
    const historyAnnouncement = vi.fn(() => "complete");
    const onSelectionChange = vi.fn();
    const saveFile = vi.fn();
    let handle!: PretableSurfaceGrid<Row, number, typeof columns>;
    const show = (selected: typeof state, data = [...source.values()]) => (
      <PretableSurface
        {...props}
        columns={columns}
        history={history}
        rows={data}
        state={selected}
        messages={{ historyAnnouncement }}
        onSelectionChange={onSelectionChange}
        saveFile={saveFile}
        onGridReady={(grid) => {
          handle = grid;
        }}
      />
    );
    const view = render(show(state));
    await submit();
    view.rerender(show(state));
    await screen.findByText("3 cells changed");
    view.rerender(show(moved));
    if (mode === "eviction") {
      await act(async () => {
        await editAmount(100);
      });
      expect(history.getSnapshot().evictions).toBe(1);
    } else {
      await submit("Done");
    }
    const both = [...source.values()];
    view.rerender(show(moved, both));
    await waitFor(() =>
      expect(action()).toHaveAttribute("aria-disabled", "false"),
    );
    historyAnnouncement.mockClear();
    await act(async () => {
      await history.undo();
    });
    if (mode !== "overlapping") {
      view.rerender(show(moved));
      await waitFor(() => expect(historyAnnouncement).toHaveBeenCalledOnce());
    }
    historyAnnouncement.mockClear();
    onSelectionChange.mockClear();
    await act(async () => {
      await history.undo();
    });
    if (mode === "overlapping") {
      // The first undo's row 1 still has an obsolete value.
      view.rerender(show(moved, [both[0]!, ...[...source.values()].slice(1)]));
    }
    expect(historyAnnouncement).not.toHaveBeenCalled();
    act(() => handle.exportCsv());
    expect(saveFile).not.toHaveBeenCalled();
    view.rerender(show(moved));
    await waitFor(() => expect(historyAnnouncement).toHaveBeenCalledOnce());
    expect(onSelectionChange).not.toHaveBeenCalled();
    act(() => handle.exportCsv());
    expect(saveFile).toHaveBeenCalledOnce();
  },
);

test("preserves a new controlled selection while waiting for edited rows", async () => {
  const { source, history } = rowsStore();
  const onSelectionChange = vi.fn();
  const onFocusChange = vi.fn();
  const shared = {
    ...props,
    columns,
    rows,
    history,
    onSelectionChange,
    onFocusChange,
  };
  const view = render(<PretableSurface {...shared} state={state} />);
  await submit();
  view.rerender(<PretableSurface {...shared} state={moved} />);
  expect(screen.queryByText("3 cells changed")).toBeNull();
  view.rerender(
    <PretableSurface {...shared} state={moved} rows={[...source.values()]} />,
  );
  await screen.findByText("3 cells changed");
  expect(onSelectionChange).not.toHaveBeenCalled();
  expect(onFocusChange).not.toHaveBeenCalled();
  expect(action()).toHaveAttribute("aria-disabled", "false");
});

test.each([false, true])(
  "guards delayed rows replay after navigation (superseded %s)",
  async (superseded) => {
    const { source, history } = rowsStore();
    const onSelectionChange = vi.fn();
    const onFocusChange = vi.fn();
    const saveFile = vi.fn();
    const siblingAnnouncement = vi.fn(() => "sibling");
    let handle!: PretableSurfaceGrid<Row, number, typeof columns>;
    const shared = { ...props, columns, history };
    const show = (rows: Row[], selected: typeof state) => (
      <>
        <PretableSurface
          {...shared}
          rows={rows}
          rangeEdit={undefined}
          messages={{ historyAnnouncement: siblingAnnouncement }}
        />
        <PretableSurface
          {...shared}
          rows={rows}
          state={selected}
          onSelectionChange={onSelectionChange}
          onFocusChange={onFocusChange}
          saveFile={saveFile}
          onGridReady={(grid) => {
            handle = grid;
          }}
        />
      </>
    );
    const view = render(show(rows, state));
    await submit();
    const edited = [...source.values()];
    view.rerender(show(edited, state));
    await screen.findByText("3 cells changed");
    view.rerender(show(edited, moved));
    onSelectionChange.mockClear();
    onFocusChange.mockClear();
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: "Undo edit" })[0]!);
    });
    expect(siblingAnnouncement).not.toHaveBeenCalled();
    expect(screen.queryByText("Undid edit")).toBeNull();
    act(() => handle.exportCsv());
    expect(saveFile).not.toHaveBeenCalled();
    const undone = [...source.values()];
    if (superseded) {
      await act(async () => {
        await history.redo();
      });
      view.rerender(show(undone, moved));
      expect(screen.queryByText(/Undid|Redid/)).toBeNull();
      act(() => handle.exportCsv());
      expect(saveFile).not.toHaveBeenCalled();
    }
    view.rerender(show([...source.values()], moved));
    await screen.findByText(superseded ? "Redid edit" : "Undid edit");
    expect(onSelectionChange).not.toHaveBeenCalled();
    expect(onFocusChange).not.toHaveBeenCalled();
    act(() => handle.exportCsv());
    expect(saveFile).toHaveBeenCalledOnce();
  },
);

test("does not reopen a synchronously revoked dialog after a lease listener runs", async () => {
  const shared = { ...props, ...local(), state };
  const view = render(<PretableSurface {...shared} />);
  const { flushSync } = await import("react-dom");
  const stop = shared.history.subscribe(() => {
    if (shared.history.getSnapshot().pending === "edit") {
      stop();
      flushSync(() =>
        view.rerender(
          <PretableSurface
            {...shared}
            rangeEdit={{ ...rangeEdit, generation: 2, columnIds: [] }}
          />,
        ),
      );
    }
  });
  await act(async () => {
    fireEvent.click(action());
  });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(shared.history.getSnapshot().pending).toBeUndefined();
  view.rerender(
    <PretableSurface {...shared} rangeEdit={{ ...rangeEdit, generation: 3 }} />,
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(action()).toHaveAttribute("aria-disabled", "false");
});

test("retires an interrupted review when Suspense restores the grid", async () => {
  const shared = { ...props, ...local(), state };
  const never = new Promise<void>(() => {});
  function Pause({ hidden }: { hidden: boolean }) {
    if (hidden) throw never;
    return null;
  }
  const tree = (hidden: boolean) => (
    <Suspense fallback="Waiting">
      <PretableSurface {...shared} />
      <Pause hidden={hidden} />
    </Suspense>
  );
  const view = render(tree(false));
  await open();
  view.rerender(tree(true));
  view.rerender(tree(false));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(action()).toHaveAttribute("aria-disabled", "false");
  expect(shared.history.getSnapshot().pending).toBeUndefined();
});

const fillGrant = { ...rangeEdit, fillDown: true };
const fillAction = () => screen.getByRole("button", { name: "Fill Down" });
const fillRows = rows.map((row) => ({
  ...row,
  status: row.id === 2 || row.id === 4 ? "High" : "Normal",
}));
function fillSetup(
  source = fillRows,
  locked = false,
  validate?: () => true | Promise<true>,
) {
  const model = createLocalRowModel({
    rows: source,
    columns: [
      column.accessor("status", {
        type: "text",
        header: "Priority",
        validate,
        editable: ({ row }) => !locked || row.id !== 4,
      }),
      amount,
    ] as const,
  });
  return {
    ...props,
    rangeEdit: fillGrant,
    state,
    model,
    history: createModelHistory(model, config),
  };
}
async function reviewFill(name = "Fill 1 cell") {
  fireEvent.click(fillAction());
  return screen.findByRole("button", { name });
}

test("offers Fill Down only by request, explains disabled states and marks only a current source", async () => {
  const shared = fillSetup();
  const view = render(<PretableSurface {...shared} rangeEdit={rangeEdit} />);
  expect(screen.queryByText("Fill Down")).toBeNull();
  view.rerender(
    <PretableSurface
      {...shared}
      state={{ selection: { anchor: null, ranges: [] } }}
    />,
  );
  expect(fillAction()).toHaveAccessibleDescription(/2–16 cells/);
  fireEvent.click(fillAction());
  expect(screen.queryByRole("dialog")).toBeNull();
  view.rerender(<PretableSurface {...shared} />);
  const cell = screen.getAllByRole("gridcell")[2]!;
  fireEvent.click(cell);
  fireEvent.compositionStart(cell);
  expect(fillAction()).toHaveAttribute("aria-disabled", "true");
  fireEvent.compositionEnd(cell);
  const confirm = await reviewFill();
  const dialog = screen.getByRole("dialog", { name: "Fill Down" });
  expect(dialog).toHaveAccessibleDescription(
    /Priority.*1 will change.*1 already matches.*Source.*Row 2.*High.*2 destinations/,
  );
  expect(cell).toHaveAttribute("data-pretable-range-source", "Source");
  const heading = within(dialog).getByRole("heading");
  expect(heading).toHaveFocus();
  fireEvent.keyDown(heading, { key: "Enter" });
  expect(shared.history.getSnapshot().undoCount).toBe(0);
  fireEvent.keyDown(heading, { key: "Tab", shiftKey: true });
  expect(confirm).toHaveFocus();
  fireEvent.keyDown(confirm, { key: "Tab" });
  expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
  fireEvent.keyDown(dialog, { key: "Escape", isComposing: true });
  expect(dialog).toBeInTheDocument();
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(cell).toHaveFocus();
  expect(cell).not.toHaveAttribute("data-pretable-range-source");
  await open();
  expect(cell).not.toHaveAttribute("data-pretable-range-source");
});

test("fills a reversed selection, publishes and announces exactly once and restores the source with undo", async () => {
  const shared = fillSetup();
  const changed = vi.fn();
  const generic = vi.fn(() => "generic");
  const reversed = {
    anchor: { ...selection.anchor, rowId: 4 },
    ranges: [{ ...selection.ranges[0]!, startRowId: 4, endRowId: 2 }],
  };
  render(
    <PretableSurface
      {...shared}
      state={{ selection: reversed }}
      onSelectionChange={changed}
      messages={{
        historyAnnouncement: generic,
        fillDownLabel: ({ part, defaultLabel, rowId }) =>
          part === "row" ? "Order " + rowId : defaultLabel!,
      }}
    />,
  );
  const confirm = await reviewFill();
  const list = screen.getByRole("list", { name: "2 destinations" });
  expect(list).toHaveAttribute("tabindex", "-1");
  const items = within(list).getAllByRole("listitem");
  // Host prose rules often add indentation, margins and wider line boxes to lists.
  expect(screen.getByRole("dialog").querySelector("ul,li,strong")).toBeNull();
  expect(
    items[0]?.querySelector("[data-pretable-fill-value]"),
  ).toHaveTextContent("High");
  expect(items[0]).toHaveTextContent(/Order 3.*Normal.*High/);
  expect(items[1]).toHaveTextContent(/Order 4.*Already matches/);
  fireEvent.click(confirm);
  await screen.findByText("Filled 1 Priority cell. 1 already matched.");
  expect(generic).not.toHaveBeenCalled();
  expect(changed).toHaveBeenCalledOnce();
  expect(changed).toHaveBeenCalledWith(selection);
  expect(shared.history.getSnapshot().undoCount).toBe(1);
  await act(async () => {
    await shared.history.undo();
  });
  expect(shared.model.getState().snapshot.dataRowAt(2)?.row.status).toBe(
    "Normal",
  );
  expect(changed).toHaveBeenLastCalledWith(selection);
  await act(async () => {
    await shared.history.redo();
  });
  expect(shared.model.getState().snapshot.dataRowAt(2)?.row.status).toBe(
    "High",
  );
});

test.each(["blank", "locked", "matches"] as const)(
  "shows Close only for %s and releases the lease",
  async (kind) => {
    const shared = fillSetup(
      kind === "matches"
        ? rows
        : kind === "blank"
          ? fillRows.map((row) =>
              row.id === 2 ? { ...row, status: "  " } : row,
            )
          : fillRows,
      true,
    );
    render(<PretableSurface {...shared} />);
    if (kind === "locked") fireEvent.click(await reviewFill());
    else fireEvent.click(fillAction());
    const close = await screen.findByRole("button", { name: "Close" });
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getAllByRole("button")).toEqual([close]);
    expect(dialog).toHaveTextContent(
      kind === "matches"
        ? /All 2 cells already match/
        : kind === "blank"
          ? /top cell is empty/
          : /Row 4 is locked.*already match/,
    );
    if (kind !== "matches") expect(close).toHaveFocus();
    fireEvent.click(close);
    expect(shared.history.getSnapshot()).toMatchObject({
      undoCount: 0,
      pending: undefined,
    });
  },
);

test.each(["fresh", "revoke", "view", "selection", "cancel"] as const)(
  "retires a pending Fill Down after %s and never retries automatically",
  async (kind) => {
    let release!: () => void;
    const validate = vi
      .fn((): true | Promise<true> => true)
      .mockImplementationOnce(
        () =>
          new Promise<true>((resolve) => {
            release = () => resolve(true);
          }),
      );
    const shared = fillSetup(fillRows, false, validate);
    const view = render(<PretableSurface {...shared} />);
    const confirm = await reviewFill();
    fireEvent.click(confirm);
    await waitFor(() => expect(validate).toHaveBeenCalledOnce());
    expect(screen.getByRole("dialog")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    expect(confirm).toBeDisabled();
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "Checking 2 destinations",
    );
    if (kind === "view") {
      await act(async () => {
        await shared.model.setQuery({
          filters: [],
          sort: [{ columnId: "amount", direction: "asc" }],
          rowGroups: [],
        }).finished;
      });
    } else if (kind === "selection")
      view.rerender(<PretableSurface {...shared} state={moved} />);
    else if (kind === "cancel")
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    else {
      act(() => {
        shared.model.applyTransaction({
          update: [{ id: 2, changes: { status: "Urgent" } }],
        });
      });
      const again = await screen.findByRole("button", { name: "Review again" });
      const dialog = screen.getByRole("dialog");
      expect(dialog).not.toHaveTextContent("High");
      expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
      if (kind === "revoke") {
        const replacement = vi.fn(({ defaultLabel }) => defaultLabel);
        view.rerender(
          <PretableSurface
            {...shared}
            rangeEdit={{ ...fillGrant, generation: 2, columnIds: [] }}
            messages={{ fillDownLabel: replacement }}
          />,
        );
        expect(replacement).not.toHaveBeenCalledWith(
          expect.objectContaining({ rowId: expect.anything() }),
        );
      } else {
        fireEvent.click(again);
        const fresh = await screen.findByRole("button", {
          name: "Fill 2 cells",
        });
        expect(
          screen.getByRole("heading", { name: "Fill Down" }),
        ).toHaveFocus();
        expect(screen.getByRole("dialog")).toHaveTextContent("Urgent");
        expect(validate).toHaveBeenCalledOnce();
        fireEvent.click(fresh);
        await screen.findByText("Filled 2 Priority cells.");
      }
    }
    await act(async () => release());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(shared.history.getSnapshot().pending).toBeUndefined();
    expect(shared.history.getSnapshot().undoCount).toBe(
      kind === "fresh" ? 1 : 0,
    );
  },
);

test("clears controlled endpoints when filling a filtered grouped report moves a destination past an unrelated row", async () => {
  const model = createLocalRowModel({
    rows: ["Normal", "Hidden", "High", "Normal", "High"].map(
      (status, index) => ({
        id: index + 1,
        status,
        amount: index === 3 ? 20 : 10,
      }),
    ),
    columns,
    initialExpansion: { kind: "expanded" },
    query: {
      sort: [{ columnId: "status", direction: "asc" }],
      filters: [{ columnId: "status", operator: "notEquals", value: "Hidden" }],
      rowGroups: [{ columnId: "amount" }],
    },
  });
  const changed = vi.fn();
  const selected = {
    anchor: { ...selection.anchor, rowId: 5 },
    ranges: [{ ...selection.ranges[0]!, startRowId: 5, endRowId: 4 }],
  };
  render(
    <PretableSurface
      {...props}
      rangeEdit={fillGrant}
      state={{ selection: selected }}
      model={model}
      history={createModelHistory(model, config)}
      onSelectionChange={changed}
    />,
  );
  const ids = () =>
    Array.from(
      { length: 4 },
      (_, i) => model.getState().snapshot.dataRowAt(i)?.rowId,
    );
  expect(ids()).toEqual([3, 5, 1, 4]);
  fireEvent.click(await reviewFill("Fill 2 cells"));
  await screen.findByText("Filled 2 Status cells.");
  expect(ids()).toEqual([1, 3, 5, 4]);
  expect(changed).toHaveBeenLastCalledWith({ anchor: null, ranges: [] });
  expect(fillAction()).toHaveAttribute("aria-disabled", "true");
  expect(action()).toHaveAttribute("aria-disabled", "true");
});

test("blocks recapture when the policy changes after a source conflict", async () => {
  let epoch = 0;
  const model = createLocalRowModel({ rows: fillRows, columns });
  const history = createModelHistory(model, {
    owner: "orders",
    policy: { generation: () => epoch, authorize: () => true },
  });
  const onFocusChange = vi.fn();
  render(
    <PretableSurface
      {...props}
      state={state}
      rangeEdit={fillGrant}
      model={model}
      history={history}
      onFocusChange={onFocusChange}
    />,
  );
  await reviewFill();
  act(() => {
    model.applyTransaction({
      update: [{ id: 2, changes: { status: "Restricted" } }],
    });
  });
  const again = await screen.findByRole("button", { name: "Review again" });
  onFocusChange.mockClear();
  epoch++;
  fireEvent.click(again);
  expect(onFocusChange).not.toHaveBeenCalled();
  expect(fillAction()).toHaveFocus();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(history.getSnapshot().pending).toBeUndefined();
  expect(history.getSnapshot().undoCount).toBe(0);
});

test("never hands a pending preview's row IDs to a revoked grant's formatter", async () => {
  const shared = fillSetup();
  const view = render(<PretableSurface {...shared} />);
  await reviewFill();
  const replacement = vi.fn(({ defaultLabel }) => defaultLabel);
  view.rerender(
    <PretableSurface
      {...shared}
      rangeEdit={{ ...fillGrant, generation: 2, columnIds: [] }}
      messages={{ fillDownLabel: replacement }}
    />,
  );
  expect(replacement).not.toHaveBeenCalledWith(
    expect.objectContaining({ rowId: expect.anything() }),
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(
    view.container.querySelector("[data-pretable-range-source]"),
  ).toBeNull();
  expect(shared.history.getSnapshot().pending).toBeUndefined();
});

test("keeps a long source verbatim and includes offscreen destinations in keyboard order", async () => {
  const value = "  urgent  ".repeat(70);
  const source = Array.from({ length: 17 }, (_, i) => ({
    id: 100 + i,
    status: i === 0 ? value : "Normal",
    amount: i,
  }));
  const shared = fillSetup(source);
  const choose = (endRowId: number) => ({
    selection: {
      ranges: [{ ...selection.ranges[0]!, startRowId: 100, endRowId }],
      anchor: { ...selection.anchor, rowId: 100 },
    },
  });
  const view = render(<PretableSurface {...shared} state={choose(116)} />);
  expect(fillAction()).toHaveAccessibleDescription(/2–16 cells/);
  view.rerender(<PretableSurface {...shared} state={choose(115)} />);
  const scrollHeight = vi
    .spyOn(Element.prototype, "scrollHeight", "get")
    .mockImplementation(function (this: Element) {
      return this.matches(
        "[data-pretable-fill-list],[data-pretable-fill-source]",
      )
        ? 500
        : 0;
    });
  try {
    const confirm = await reviewFill("Fill 15 cells");
    const list = screen.getByRole("list", { name: "15 destinations" });
    expect(list).toHaveAttribute("tabindex", "0");
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(15);
    expect(items[14]).toHaveTextContent("Row 16");
    expect(items[0]).toHaveTextContent(/Normal.*Source value/);
    expect(list.textContent).not.toContain(value);
    expect(screen.getByRole("dialog")).not.toHaveTextContent("0 already match");
    const region = screen.getByRole("region", { name: /Source.*Row 1$/ });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(
      region.querySelector("[data-pretable-fill-value]")?.textContent,
    ).toBe(value);
    fireEvent.keyDown(confirm, { key: "Tab" });
    expect(region).toHaveFocus();
    fireEvent.keyDown(region, { key: "Tab", shiftKey: true });
    expect(confirm).toHaveFocus();
  } finally {
    scrollHeight.mockRestore();
  }
});

test("describes the Fill Down dialog only by elements it currently renders", async () => {
  const shared = fillSetup();
  render(<PretableSurface {...shared} />);
  const described = () => {
    const dialog = screen.getByRole("dialog", { name: "Fill Down" });
    const ids = dialog.getAttribute("aria-describedby")!.split(" ");
    expect(ids.filter((id) => !document.getElementById(id))).toEqual([]);
    return ids.length;
  };
  // Before the review is ready there is no source or destination list.
  fireEvent.click(fillAction());
  expect(described()).toBe(2);
  // With the preview showing, all four parts describe the dialog.
  await screen.findByRole("button", { name: "Fill 1 cell" });
  expect(described()).toBe(4);
  // A conflict removes the preview again and leaves its message.
  act(() => {
    shared.model.applyTransaction({
      update: [{ id: 2, changes: { status: "Urgent" } }],
    });
  });
  await screen.findByRole("button", { name: "Review again" });
  expect(described()).toBe(2);
});

test("describes the Fill Down dialog only by rendered elements when the source is blank", async () => {
  render(
    <PretableSurface
      {...fillSetup(
        fillRows.map((row) => (row.id === 2 ? { ...row, status: "" } : row)),
      )}
    />,
  );
  fireEvent.click(fillAction());
  await screen.findByRole("button", { name: "Close" });
  const ids = screen
    .getByRole("dialog", { name: "Fill Down" })
    .getAttribute("aria-describedby")!
    .split(" ");
  expect(ids.filter((id) => !document.getElementById(id))).toEqual([]);
});

test("does not turn a lock refusal into a retry when data later changes", async () => {
  const shared = fillSetup(fillRows, true);
  render(<PretableSurface {...shared} />);
  fireEvent.click(await reviewFill());
  await screen.findByRole("button", { name: "Close" });
  // The refusal replaces the preview, so the dialog must stop naming it.
  const ids = screen
    .getByRole("dialog", { name: "Fill Down" })
    .getAttribute("aria-describedby")!
    .split(" ");
  expect(ids.filter((id) => !document.getElementById(id))).toEqual([]);
  act(() => {
    shared.model.applyTransaction({
      update: [{ id: 2, changes: { status: "Urgent" } }],
    });
  });
  expect(screen.queryByRole("button", { name: "Review again" })).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("declines a new review if sorting moves an interior destination outside unchanged endpoints", async () => {
  const shared = fillSetup();
  await shared.model.setQuery({
    sort: [{ columnId: "amount", direction: "asc" }],
    filters: [],
    rowGroups: [],
  }).finished;
  render(<PretableSurface {...shared} />);
  await reviewFill();
  act(() => {
    shared.model.applyTransaction({
      update: [{ id: 3, changes: { amount: 1000 } }],
    });
  });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(shared.history.getSnapshot().pending).toBeUndefined();
});

test("protects row labels and focus callbacks when only the policy generation changes", async () => {
  let epoch = 0;
  const model = createLocalRowModel({ rows: fillRows, columns });
  const history = createModelHistory(model, {
    owner: "orders",
    policy: { generation: () => epoch, authorize: () => true },
  });
  const shared = { ...props, state, rangeEdit: fillGrant, model, history };
  const view = render(<PretableSurface {...shared} />);
  await reviewFill();
  expect(screen.getByRole("heading", { name: "Fill Down" })).toHaveFocus();
  const onFocusChange = vi.fn();
  epoch++;
  const replacement = vi.fn(({ defaultLabel }) => defaultLabel);
  view.rerender(
    <PretableSurface
      {...shared}
      messages={{ fillDownLabel: replacement }}
      onFocusChange={onFocusChange}
    />,
  );
  expect(replacement).not.toHaveBeenCalledWith(
    expect.objectContaining({ rowId: expect.anything() }),
  );
  expect(onFocusChange).not.toHaveBeenCalled();
  expect(fillAction()).toHaveFocus();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(history.getSnapshot().pending).toBeUndefined();
});

test("keeps the active destination on Fill Down undo instead of resetting focus to the source", async () => {
  const shared = fillSetup();
  const onFocusChange = vi.fn();
  render(<PretableSurface {...shared} onFocusChange={onFocusChange} />);
  fireEvent.click(screen.getAllByRole("gridcell")[6]!);
  fireEvent.click(await reviewFill());
  await screen.findByText("Filled 1 Priority cell. 1 already matched.");
  onFocusChange.mockClear();
  await act(async () => {
    await shared.history.undo();
  });
  expect(onFocusChange).toHaveBeenLastCalledWith({
    ref: { kind: "data", rowId: 4 },
    columnId: "status",
  });
});

test.each(["source", "unrelated", "same"] as const)(
  "reconciles application-owned rows before offering a fresh review (%s replacement)",
  async (kind) => {
    const { source, history } = rowsStore();
    source.set(2, { ...source.get(2)!, status: "High" });
    source.set(4, { ...source.get(4)!, status: "High" });
    const shared = { ...props, columns, state, history, rangeEdit: fillGrant };
    const show = () => (
      <PretableSurface {...shared} rows={[...source.values()]} />
    );
    const view = render(show());
    await reviewFill();
    if (kind !== "same") {
      const id = kind === "source" ? 2 : 5;
      source.set(id, { ...source.get(id)!, status: "Urgent" });
    }
    view.rerender(show());
    expect(history.getSnapshot().pending).toBeUndefined();
    expect(history.getSnapshot().undoCount).toBe(0);
    if (kind !== "source") {
      expect(screen.queryByRole("dialog")).toBeNull();
      return;
    }
    const again = await screen.findByRole("button", { name: "Review again" });
    const dialog = screen.getByRole("dialog");
    expect(dialog).not.toHaveTextContent("High");
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
    fireEvent.click(again);
    const confirm = await screen.findByRole("button", { name: "Fill 2 cells" });
    expect(screen.getByRole("heading", { name: "Fill Down" })).toHaveFocus();
    expect(screen.getByRole("region", { name: /Source/ })).toHaveTextContent(
      "Urgent",
    );
    expect(source.get(3)?.status).toBe("Pending");
    expect(source.get(4)?.status).toBe("High");
    expect(history.getSnapshot().undoCount).toBe(0);
    fireEvent.click(confirm);
    await waitFor(() => expect(history.getSnapshot().undoCount).toBe(1));
    expect(screen.queryByText("Filled 2 Status cells.")).toBeNull();
    view.rerender(show());
    await screen.findByText("Filled 2 Status cells.");
    expect(source.get(3)?.status).toBe("Urgent");
    expect(source.get(4)?.status).toBe("Urgent");
  },
);

test("keeps publication blocked but suppresses selection, focus and feedback if policy changes before rows arrive", async () => {
  let epoch = 1;
  const { source, history } = rowsStore(() => epoch);
  source.set(2, { ...source.get(2)!, status: "High" });
  const onSelectionChange = vi.fn();
  const onFocusChange = vi.fn();
  const shared = {
    ...props,
    columns,
    state,
    history,
    rangeEdit: fillGrant,
    onSelectionChange,
    onFocusChange,
  };
  const initial = [...source.values()];
  const view = render(<PretableSurface {...shared} rows={initial} />);
  fireEvent.click(await reviewFill("Fill 2 cells"));
  await waitFor(() => expect(history.getSnapshot().undoCount).toBe(1));
  epoch++;
  view.rerender(<PretableSurface {...shared} rows={[...initial]} />);
  expect(fillAction()).toHaveAttribute("aria-disabled", "true");
  view.rerender(<PretableSurface {...shared} rows={[...source.values()]} />);
  await waitFor(() =>
    expect(fillAction()).toHaveAttribute("aria-disabled", "false"),
  );
  expect(screen.queryByText(/Filled 2/)).toBeNull();
  expect(onSelectionChange).not.toHaveBeenCalled();
  expect(onFocusChange).not.toHaveBeenCalled();
});

test("retires the model-owned Fill Down bookmark before undo after a policy change", async () => {
  let epoch = 1;
  const model = createLocalRowModel({ rows: fillRows, columns });
  const history = createModelHistory(model, {
    owner: "orders",
    policy: { generation: () => epoch, authorize: () => true },
  });
  const onSelectionChange = vi.fn();
  const onFocusChange = vi.fn();
  render(
    <PretableSurface
      {...props}
      state={state}
      history={history}
      model={model}
      rangeEdit={fillGrant}
      onSelectionChange={onSelectionChange}
      onFocusChange={onFocusChange}
    />,
  );
  fireEvent.click(await reviewFill());
  await screen.findByText("Filled 1 Status cell. 1 already matched.");
  onSelectionChange.mockClear();
  onFocusChange.mockClear();
  epoch++;
  await act(async () => {
    await history.undo();
  });
  expect(history.getSnapshot().redoCount).toBe(1);
  expect(onSelectionChange).not.toHaveBeenCalled();
  expect(onFocusChange).not.toHaveBeenCalled();
});

test.each([2, 4])(
  "drops the preview if row formatter %i replaces the source without rendering",
  async (replaceAt) => {
    const { source, history } = rowsStore();
    source.set(2, { ...source.get(2)!, status: "High" });
    const ids: unknown[] = [];
    render(
      <PretableSurface
        {...props}
        columns={columns}
        rows={[...source.values()]}
        state={state}
        history={history}
        rangeEdit={fillGrant}
        messages={{
          fillDownLabel: ({ part, rowId, defaultLabel }) => {
            if (part === "row") {
              ids.push(rowId);
              if (rowId === replaceAt)
                source.set(2, { ...source.get(2)!, status: "Urgent" });
            }
            return defaultLabel!;
          },
        }}
      />,
    );
    await act(async () => fireEvent.click(fillAction()));
    await waitFor(() => expect(ids).toContain(replaceAt));
    expect(ids.at(-1)).toBe(replaceAt);
    expect(history.getSnapshot().pending).toBeUndefined();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(history.getSnapshot().undoCount).toBe(0);
  },
);

test.each(["selection", "focus", "message"] as const)(
  "suppresses later feedback if the %s callback revokes publication access",
  async (kind) => {
    let epoch = 1;
    const model = createLocalRowModel({ rows: fillRows, columns });
    const history = createModelHistory(model, {
      owner: "orders",
      policy: { generation: () => epoch, authorize: () => true },
    });
    const onSelectionChange = vi.fn(() => {
      if (kind === "selection") epoch++;
    });
    const onFocusChange = vi.fn(() => {
      if (kind === "focus") epoch++;
    });
    render(
      <PretableSurface
        {...props}
        state={state}
        history={history}
        model={model}
        rangeEdit={fillGrant}
        onSelectionChange={onSelectionChange}
        onFocusChange={onFocusChange}
        messages={{
          fillDownLabel: ({ part, defaultLabel }) => {
            if (kind === "message" && part === "filled") epoch++;
            return defaultLabel!;
          },
        }}
      />,
    );
    fireEvent.click(await reviewFill());
    await waitFor(() => expect(onSelectionChange).toHaveBeenCalledOnce());
    expect(history.getSnapshot().undoCount).toBe(1);
    if (kind === "selection") expect(onFocusChange).not.toHaveBeenCalled();
    expect(screen.queryByText(/Filled 1 Status/)).toBeNull();
  },
);

test("mirrors the Fill Down comparison arrow using the toolbar direction regardless of language", async () => {
  render(<PretableSurface {...fillSetup()} />);
  const button = fillAction();
  button.style.direction = "rtl";
  await reviewFill();
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveAttribute("data-pretable-fill-rtl");
  button.style.direction = "ltr";
  fireEvent(window, new Event("resize"));
  expect(dialog).not.toHaveAttribute("data-pretable-fill-rtl");
});
