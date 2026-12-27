import "@testing-library/jest-dom/vitest";
import { useState } from "react";
import {
  createColumnHelper,
  createLocalRowModel,
  createModelHistory,
} from "@pretable/core";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PretableSurface, type PretableSurfaceGrid } from "../pretable-surface";
import { createExcelExport } from "../excel";

afterEach(cleanup);
const rows = [
  { id: "a", name: "Ada", amount: 10 },
  { id: "b", name: "Grace", amount: 20 },
];
type Person = (typeof rows)[number];
const column = createColumnHelper<Person>();
const columns = [
  column.accessor("name", { type: "text", header: "Name", editable: true }),
  column.accessor("amount", {
    type: "number",
    header: "Amount",
    aggregate: "sum",
  }),
] as const;
const quickFilter = {
  coverage: "complete",
  generation: 1,
  columns: [{ id: "name", source: "display" }],
} as const;
const props = {
  ariaLabel: "People",
  viewportHeight: 320,
  toolPanel: false,
} as const;
const local = { ...props, rows, columns, quickFilter };
const query = { filters: [], sort: [], rowGroups: [] } as const;
type Grid = PretableSurfaceGrid<Person, string, typeof columns>;
const input = () =>
  screen.getByRole("textbox", { name: "Quick filter in People" });
const grid = () => screen.getByRole("grid");
const draft = (value: string) =>
  fireEvent.change(input(), { target: { value } });
const clear = () =>
  fireEvent.click(screen.getByRole("button", { name: "Clear quick filter" }));
async function submit(value: string) {
  draft(value);
  fireEvent.keyDown(input(), { key: "Enter" });
  await screen.findByText("1 of 2 rows", {
    selector: "[data-pretable-quick-filter-count]",
  });
}
const selection = {
  anchor: null,
  ranges: [
    {
      startRowId: "a",
      endRowId: "b",
      startColumnId: "amount" as const,
      endColumnId: "amount" as const,
    },
  ],
};
const grant = {
  sourceId: "people",
  generation: 1,
  coverage: "complete",
  views: ["table"],
  fields: ["name", "amount"],
} as const;
const excelExport = createExcelExport({
  sourceId: grant.sourceId,
  scope: { getSnapshot: () => grant, subscribe: () => () => {} },
  createWorker() {
    throw new Error("Preview only");
  },
});

it("blocks downloads and grid gestures at draft divergence, including the retained handle", async () => {
  let handle!: Grid;
  const saveFile = vi.fn();
  const copyToClipboard = vi.fn();
  const onPaste = vi.fn();
  render(
    <PretableSurface
      {...local}
      state={{ selection }}
      onGridReady={(g) => {
        handle = g;
      }}
      {...{ saveFile, copyToClipboard, onPaste, excelExport }}
    />,
  );
  draft("Ada");
  act(() => {
    handle.exportCsv();
    expect.soft(handle.openExcelExport()).toBe("unavailable");
    handle.beginEdit({ rowId: "a", columnId: "name", value: "Ada" });
    handle.toggleRowSelection("a");
  });
  expect.soft(saveFile).not.toHaveBeenCalled();
  expect.soft(handle.getState().editing).toBeFalsy();
  expect.soft(handle.isRowSelected("a")).toBe(false);
  expect(fireEvent.keyDown(input(), { key: "c", ctrlKey: true })).toBe(true);
  fireEvent.keyDown(grid(), { key: "c", ctrlKey: true });
  fireEvent.paste(grid(), { clipboardData: { getData: () => "Grace" } });
  await act(async () => {});
  expect(copyToClipboard).not.toHaveBeenCalled();
  expect(onPaste).not.toHaveBeenCalled();
});

it("keeps checked IDs across filtering and never widens an empty selected intersection", async () => {
  let handle!: Grid;
  const saveFile = vi.fn();
  render(
    <PretableSurface
      {...local}
      saveFile={saveFile}
      onGridReady={(g) => {
        handle = g;
      }}
    />,
  );
  act(() => handle.toggleRowSelection("b"));
  await submit("Ada");
  act(() => handle.exportCsv({ onlySelected: true }));
  expect(saveFile.mock.calls[0]?.[0].text ?? "").not.toContain("Ada");
  saveFile.mockClear();
  clear();
  await screen.findByText("2 of 2 rows", {
    selector: "[data-pretable-quick-filter-count]",
  });
  act(() => handle.exportCsv({ onlySelected: true }));
  expect(saveFile.mock.calls[0]![0].text).toContain("Grace");
  expect(saveFile.mock.calls[0]![0].text).not.toContain("Ada");
});

it("rechecks the model before handing off a file, including reentrant host updates", async () => {
  const model = createLocalRowModel({ rows, columns, quickFilter });
  const saveFile = vi.fn();
  let handle!: Grid;
  render(
    <PretableSurface
      {...props}
      model={model}
      saveFile={saveFile}
      onGridReady={(g) => {
        handle = g;
      }}
      onExport={() => {
        model.setQuery({ ...query, quickFilterText: "Ada" });
        return {
          text: "old",
          scope: "all" as const,
          rowCount: 2,
          complete: true,
          omissions: [],
        };
      }}
    />,
  );
  act(() => handle.exportCsv());
  expect(saveFile).not.toHaveBeenCalled();
  await screen.findByText("1 of 2 rows", {
    selector: "[data-pretable-quick-filter-count]",
  });
});

it("invalidates a filtered Excel review as soon as the model changes", async () => {
  let handle!: Grid;
  const model = createLocalRowModel({ rows, columns, quickFilter });
  render(
    <PretableSurface
      {...props}
      model={model}
      excelExport={excelExport}
      onGridReady={(g) => {
        handle = g;
      }}
    />,
  );
  await submit("Ada");
  act(() => {
    expect(handle.openExcelExport()).toBe("opened");
  });
  await screen.findByText("Filtered table · All matching rows");
  expect(screen.getByRole("dialog")).toHaveTextContent("Ada");
  expect(screen.getByRole("dialog")).not.toHaveTextContent("Grace");
  act(() => {
    model.setQuery({ ...query, quickFilterText: "Grace" });
  });
  expect(screen.getByRole("dialog")).not.toHaveTextContent("Ada");
  await screen.findByText("Review the latest report before exporting.");
});

it("refuses pivot for drafts and committed text, and returns from Pivot with a fresh field", async () => {
  const authority = {
    ...grant,
    canInspect: true,
    pivotFields: grant.fields,
    detailFields: grant.fields,
  };
  const pivot = {
    scope: { getSnapshot: () => authority, subscribe: () => () => {} },
    config: { rows: "name", columns: "amount", measure: { kind: "count" } },
  } as const;
  let handle!: Grid;
  const notify = vi.fn();
  render(
    <PretableSurface
      {...local}
      pivot={pivot}
      onQueryChange={notify}
      onGridReady={(g) => {
        handle = g;
      }}
    />,
  );
  const button = () => screen.getByRole("button", { name: "Pivot" });
  expect(button()).toBeEnabled();
  draft("Ada");
  expect(button()).toBeDisabled();
  fireEvent.keyDown(input(), { key: "Enter" });
  await screen.findByText("1 of 2 rows", {
    selector: "[data-pretable-quick-filter-count]",
  });
  expect(button()).toBeDisabled();
  expect(screen.getByText("Clear Quick Filter to open Pivot")).toBeVisible();
  clear();
  await screen.findByText("2 of 2 rows", {
    selector: "[data-pretable-quick-filter-count]",
  });
  fireEvent.click(button());
  expect(
    screen.queryByRole("textbox", { name: "Quick filter in People" }),
  ).toBeNull();
  notify.mockClear();
  expect(() => handle.setQuery({ ...query, quickFilterText: "Ada" })).toThrow();
  expect(notify).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Table" }));
  expect(input()).toHaveValue("");
});

it("keeps the all-input server total but disables the filtered server answer while active", async () => {
  const keys = { requestKey: "people", aggregateDefinitionKey: "sum" };
  const server = (amount: number) =>
    ({
      ...keys,
      authority: "server",
      result: {
        ...keys,
        state: "ready",
        completeness: "complete",
        values: { amount },
      },
    }) as const;
  const v = render(
    <PretableSurface
      {...local}
      summaries={{ filtered: server(31), all: server(30) }}
    />,
  );
  const band = (scope: string) =>
    v.container.querySelector(`[data-pretable-summary-scope="${scope}"]`);
  expect(band("filtered")).toHaveTextContent("31");
  await submit("Ada");
  expect(band("filtered")).toHaveTextContent(/unavailable/i);
  expect(band("filtered")).not.toHaveTextContent("31");
  expect(band("all")).toHaveTextContent("30");
  clear();
  await screen.findByText("2 of 2 rows", {
    selector: "[data-pretable-quick-filter-count]",
  });
  expect(band("filtered")).toHaveTextContent("31");
});

it("withdraws previous statistics before filter commit and excludes hidden IDs", async () => {
  render(
    <PretableSurface
      {...local}
      state={{ selection }}
      selectionStatistics={{ ...quickFilter, columns: ["amount"] }}
    />,
  );
  const strip = screen.getByRole("region", { name: "Selection statistics" });
  await within(strip).findByText("30");
  draft("Ada");
  expect(strip).not.toHaveTextContent("30");
  fireEvent.keyDown(input(), { key: "Enter" });
  await screen.findByText("1 of 2 rows", {
    selector: "[data-pretable-quick-filter-count]",
  });
  expect(strip).not.toHaveTextContent("30");
});

it("replays a committed edit through the filter and blocks undo while a new draft is pending", async () => {
  const model = createLocalRowModel({ rows, columns, quickFilter });
  const history = createModelHistory(model, {
    owner: "local",
    policy: "allow-all",
  });
  render(<PretableSurface {...props} model={model} history={history} />);
  await submit("Ada");
  fireEvent.doubleClick(within(grid()).getByText("Ada"));
  const editor = await within(grid()).findByRole("textbox");
  fireEvent.change(editor, { target: { value: "Carol" } });
  fireEvent.keyDown(editor, { key: "Enter" });
  await screen.findByText("0 of 2 rows", {
    selector: "[data-pretable-quick-filter-count]",
  });
  expect(history.getSnapshot().undoCount).toBe(1);
  draft("Grace");
  const undo = screen.getByRole("button", { name: /Undo/ });
  expect(undo).toHaveAttribute("aria-disabled", "true");
  fireEvent.keyDown(grid(), { key: "z", ctrlKey: true });
  expect(history.getSnapshot().undoCount).toBe(1);
  fireEvent.keyDown(input(), { key: "Escape" });
  fireEvent.click(undo);
  await waitFor(() => expect(grid()).toHaveTextContent("Ada"));
  const redo = screen.getByRole("button", { name: /Redo/ });
  act(() => {
    model.setQuery({ ...query, quickFilterText: "Grace" });
    redo.click();
  });
  await screen.findByText("1 of 2 rows", {
    selector: "[data-pretable-quick-filter-count]",
  });
  expect(history.getSnapshot().redoCount).toBe(1);
});

it("resolves symbolic exclusions and ranges against committed matching rows for selected exports", async () => {
  let handle!: Grid;
  const saveFile = vi.fn();
  const copyToClipboard = vi.fn();
  render(
    <PretableSurface
      {...local}
      saveFile={saveFile}
      copyToClipboard={copyToClipboard}
      onGridReady={(g) => {
        handle = g;
      }}
    />,
  );
  await submit("Ada");
  act(() => {
    handle.selectAllVisibleRows();
    handle.toggleRowSelection("a");
  });
  act(() => handle.exportCsv({ onlySelected: true }));
  expect(saveFile.mock.calls[0]?.[0].text ?? "").not.toContain("Ada");
  fireEvent.keyDown(grid(), { key: "c", ctrlKey: true });
  expect(copyToClipboard).not.toHaveBeenCalled();
  act(() => {
    handle.clearSelection();
    handle.selectRowRange("a", "a");
  });
  saveFile.mockClear();
  act(() => handle.exportCsv({ onlySelected: true }));
  expect(saveFile.mock.calls[0]![0].text).toContain("Ada");
  fireEvent.keyDown(grid(), { key: "c", ctrlKey: true });
  expect(copyToClipboard).toHaveBeenCalledOnce();
});

it("refuses new commands when the scoped result becomes invalid or hidden", async () => {
  let handle!: Grid;
  const saveFile = vi.fn();
  render(
    <PretableSurface
      {...local}
      saveFile={saveFile}
      excelExport={excelExport}
      onGridReady={(g) => {
        handle = g;
      }}
    />,
  );
  await submit("Ada");
  draft("x".repeat(513));
  act(() => handle.exportCsv());
  expect(saveFile).not.toHaveBeenCalled();
  expect(handle.openExcelExport()).toBe("unavailable");
  fireEvent.keyDown(input(), { key: "Escape" });
  act(() => {
    handle.setColumnVisible("name", false);
    handle.exportCsv();
  });
  expect(saveFile).not.toHaveBeenCalled();
  expect(grid()).not.toHaveTextContent("Ada");
  expect(handle.openExcelExport()).toBe("unavailable");
});

it("cancels an in-flight paste before the new filter can commit", async () => {
  const model = createLocalRowModel({ rows, columns, quickFilter });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const beforeRowChange = vi.fn(() => gate);
  render(
    <PretableSurface
      {...props}
      model={model}
      beforeRowChange={beforeRowChange}
    />,
  );
  const cell = within(grid()).getByText("Ada");
  fireEvent.click(cell);
  fireEvent.paste(cell, { clipboardData: { getData: () => "Carol" } });
  await waitFor(() => expect(beforeRowChange).toHaveBeenCalled());
  await submit("Ada");
  await act(async () => {
    release();
  });
  expect(grid()).toHaveTextContent("Ada");
  expect(model.getState().snapshot.dataRowAt(0)?.row.name).toBe("Ada");
});

it("keeps a controlled hidden selection across host echoes, visible gestures and Clear", async () => {
  const saveFile = vi.fn();
  const observed = vi.fn();
  let handle!: Grid;
  function Controlled() {
    const [rowIds, setIds] = useState(["b"]);
    return (
      <PretableSurface
        {...local}
        state={{ rowSelection: { kind: "explicit", rowIds } }}
        onGridReady={(g) => {
          handle = g;
        }}
        saveFile={saveFile}
        onRowSelectionChange={(ids) => {
          observed(ids);
          setIds(ids);
        }}
      />
    );
  }
  render(<Controlled />);
  await submit("Ada");
  expect.soft(observed).not.toHaveBeenCalled();
  act(() => handle.toggleRowSelection("a"));
  expect.soft(observed).toHaveBeenLastCalledWith(["a", "b"]);
  act(() => handle.toggleRowSelection("a"));
  expect.soft(observed).toHaveBeenLastCalledWith(["b"]);
  clear();
  await screen.findByText("2 of 2 rows", {
    selector: "[data-pretable-quick-filter-count]",
  });
  expect.soft(handle.isRowSelected("b")).toBe(true);
  act(() => handle.exportCsv({ onlySelected: true }));
  expect(saveFile.mock.calls[0]![0].text).toContain("Grace");
  expect(saveFile.mock.calls[0]![0].text).not.toContain("Ada");
});

it.each(["Escape", "Esc"])(
  "blocks grid %s selection clearing during a draft but lets the field cancel",
  (key) => {
    let handle!: Grid;
    render(
      <PretableSurface
        {...local}
        onGridReady={(g) => {
          handle = g;
        }}
      />,
    );
    act(() => handle.toggleRowSelection("b"));
    draft("Ada");
    fireEvent.keyDown(grid(), { key });
    expect(handle.isRowSelected("b")).toBe(true);
    fireEvent.keyDown(input(), { key: "Escape" });
    expect(input()).toHaveValue("");
    fireEvent.keyDown(grid(), { key });
    expect(handle.isRowSelected("b")).toBe(false);
  },
);

it.each(["paste", "paste permission", "paste validation", "edit"])(
  "retires a pending %s on access replacement even when the text is empty",
  async (action) => {
    let release!: () => void;
    const gate = new Promise<true>((resolve) => {
      release = () => resolve(true);
    });
    const validate = vi.fn(() => gate);
    const permission = vi.fn(() => gate);
    const schema = [
      column.accessor("name", {
        type: "text",
        header: "Name",
        editable: action === "paste permission" ? permission : true,
        validate,
      }),
    ] as const;
    const onPaste = vi.fn();
    const onRowChange = vi.fn();
    const shared = { ...local, columns: schema, onPaste, onRowChange };
    const view = render(<PretableSurface {...shared} />);
    const cell = within(grid()).getByText("Ada");
    if (action !== "edit") {
      fireEvent.click(cell);
      fireEvent.paste(cell, { clipboardData: { getData: () => "Carol" } });
    } else {
      fireEvent.doubleClick(cell);
      const editor = await within(grid()).findByRole("textbox");
      fireEvent.change(editor, { target: { value: "Carol" } });
      fireEvent.keyDown(editor, { key: "Enter" });
    }
    await waitFor(() =>
      expect(
        action === "paste permission" ? permission : validate,
      ).toHaveBeenCalled(),
    );
    view.rerender(
      <PretableSurface
        {...shared}
        rows={
          action === "edit" || action === "paste validation"
            ? rows
            : rows.map((row) => ({ ...row, name: "New" }))
        }
        quickFilter={{ ...quickFilter, generation: 2 }}
      />,
    );
    await screen.findByText("2 of 2 rows", {
      selector: "[data-pretable-quick-filter-count]",
    });
    await act(async () => {
      release();
    });
    if (action === "paste permission") expect(validate).not.toHaveBeenCalled();
    expect(onPaste).not.toHaveBeenCalled();
    expect(onRowChange).not.toHaveBeenCalled();
    expect(within(grid()).queryByRole("textbox")).toBeNull();
  },
);

it.each(["handle", "Escape", "hidden only"])(
  "clears controlled hidden checks through %s",
  async (action) => {
    const observed = vi.fn();
    let handle!: Grid;
    function Controlled() {
      const [rowIds, setIds] = useState(["b", "missing"]);
      return (
        <PretableSurface
          {...local}
          state={{ rowSelection: { kind: "explicit", rowIds } }}
          onGridReady={(g) => {
            handle = g;
          }}
          onRowSelectionChange={(ids) => {
            observed(ids);
            setIds(ids);
          }}
        />
      );
    }
    render(<Controlled />);
    await submit("Ada");
    expect.soft(observed).not.toHaveBeenCalled();
    if (action !== "hidden only") {
      act(() => handle.toggleRowSelection("a"));
      expect.soft(observed).toHaveBeenLastCalledWith(["a", "b"]);
    }
    if (action === "Escape") fireEvent.keyDown(grid(), { key: "Escape" });
    else act(() => handle.clearSelection());
    expect.soft(observed).toHaveBeenLastCalledWith([]);
    clear();
    await screen.findByText("2 of 2 rows", {
      selector: "[data-pretable-quick-filter-count]",
    });
    expect(handle.isRowSelected("b")).toBe(false);
  },
);

it("drops deleted hidden checks before notifying a controlled host", async () => {
  const model = createLocalRowModel({ rows, columns, quickFilter });
  const observed = vi.fn();
  let handle!: Grid;
  function Controlled() {
    const [rowIds, setIds] = useState(["b"]);
    return (
      <PretableSurface
        {...props}
        model={model}
        state={{ rowSelection: { kind: "explicit", rowIds } }}
        onGridReady={(g) => {
          handle = g;
        }}
        onRowSelectionChange={(ids) => {
          observed(ids);
          setIds(ids);
        }}
      />
    );
  }
  render(<Controlled />);
  await submit("Ada");
  expect(observed).not.toHaveBeenCalled();
  act(() => {
    model.applyTransaction({ remove: ["b"] });
  });
  await waitFor(() => expect(observed).toHaveBeenLastCalledWith([]));
  act(() => handle.toggleRowSelection("a"));
  expect(observed).toHaveBeenLastCalledWith(["a"]);
});

it.each(["missing", "incomplete", "allowed"])(
  "requires Excel authority for a row-aware display formatter (%s)",
  async (mode) => {
    const schema = [
      {
        ...columns[0],
        format: ({ row }: { row: Person }) =>
          row.amount === 10 ? "west" : "east",
      },
      columns[1],
    ] as const;
    const authority = {
      ...grant,
      fields: mode === "incomplete" ? ["name"] : grant.fields,
      ...(mode === "missing" ? {} : { computed: { name: ["amount"] } }),
    };
    const excel = createExcelExport({
      sourceId: grant.sourceId,
      scope: { getSnapshot: () => authority, subscribe: () => () => {} },
      createWorker() {
        throw new Error("Preview only");
      },
    });
    let open!: () => void;
    render(
      <PretableSurface
        {...local}
        columns={schema}
        excelExport={excel}
        onGridReady={(g) => {
          open = () => {
            g.openExcelExport();
          };
        }}
      />,
    );
    await submit("west");
    act(open);
    if (mode === "allowed")
      await screen.findByText("Filtered table · All matching rows");
    else await screen.findByText("Export is no longer available.");
  },
);

it.each(["arrow", "shift arrow", "click", "pointer"])(
  "allows %s focus navigation without changing selection during a draft",
  (action) => {
    const onSelectedRowIdChange = vi.fn();
    const onSelectionChange = vi.fn();
    const schema = [columns[0]] as const;
    render(
      <PretableSurface
        {...local}
        columns={schema}
        selectFocusedRowOnArrowKey
        onSelectedRowIdChange={onSelectedRowIdChange}
        onSelectionChange={onSelectionChange}
      />,
    );
    const ada = within(grid()).getByText("Ada");
    const grace = within(grid()).getByText("Grace");
    fireEvent.click(ada);
    expect(onSelectedRowIdChange).toHaveBeenCalledWith("a");
    onSelectedRowIdChange.mockClear();
    onSelectionChange.mockClear();
    draft("Ada");
    if (action === "click") fireEvent.click(grace);
    else if (action === "pointer")
      fireEvent.pointerDown(grace, { button: 0, pointerId: 1 });
    else
      fireEvent.keyDown(grid(), {
        key: "ArrowDown",
        shiftKey: action === "shift arrow",
      });
    expect(grace.closest("[data-pretable-cell]")).toHaveAttribute(
      "data-pretable-focused",
      "true",
    );
    expect.soft(onSelectedRowIdChange).not.toHaveBeenCalled();
    expect.soft(onSelectionChange).not.toHaveBeenCalled();
    expect(ada.closest("[data-pretable-cell]")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(grace.closest("[data-pretable-cell]")).toHaveAttribute(
      "data-pretable-selected",
      "false",
    );
  },
);

it.each(["range", "all except", "empty"])(
  "exports and copies the live %s selection after Clear",
  async (mode) => {
    let handle!: Grid;
    const saveFile = vi.fn();
    const copyToClipboard = vi.fn();
    render(
      <PretableSurface
        {...local}
        {...{ saveFile, copyToClipboard }}
        onGridReady={(g) => {
          handle = g;
        }}
      />,
    );
    await submit("Ada");
    act(() => {
      if (mode === "range") handle.selectRowRange("a", "a");
      if (mode === "all except") {
        handle.selectAllVisibleRows();
        handle.toggleRowSelection("a");
      }
    });
    clear();
    await screen.findByText("2 of 2 rows", {
      selector: "[data-pretable-quick-filter-count]",
    });
    act(() => handle.exportCsv({ onlySelected: true }));
    fireEvent.keyDown(grid(), { key: "c", ctrlKey: true });
    const text = saveFile.mock.calls[0]![0].text;
    if (mode === "empty") {
      expect(text).toContain("Ada");
      expect(text).toContain("Grace");
      expect(copyToClipboard).not.toHaveBeenCalled();
      return;
    }
    const expected = mode === "range" ? "Ada" : "Grace";
    const omitted = mode === "range" ? "Grace" : "Ada";
    expect.soft(text).toContain(expected);
    expect.soft(text).not.toContain(omitted);
    expect
      .soft(copyToClipboard.mock.calls[0]?.[0].text ?? "")
      .toContain(expected);
    expect
      .soft(copyToClipboard.mock.calls[0]?.[0].text ?? "")
      .not.toContain(omitted);
  },
);

it("keeps a selection empty when a typed filter still hides the checked row after Clear", async () => {
  let handle!: Grid;
  const saveFile = vi.fn();
  render(
    <PretableSurface
      {...local}
      saveFile={saveFile}
      onGridReady={(g) => {
        handle = g;
      }}
    />,
  );
  act(() => handle.toggleRowSelection("b"));
  act(() =>
    handle.setQuery({
      ...query,
      quickFilterText: "Ada",
      filters: [{ columnId: "amount", operator: "lte", value: 10 }],
    }),
  );
  await screen.findByText("1 of 2 rows", {
    selector: "[data-pretable-quick-filter-count]",
  });
  clear();
  await waitFor(() => expect(input()).toHaveValue(""));
  await waitFor(() => expect(grid()).not.toHaveAttribute("aria-busy", "true"));
  act(() => handle.exportCsv({ onlySelected: true }));
  expect(saveFile.mock.calls[0]?.[0].text ?? "").not.toContain("Ada");
});

it.each([false, true])(
  "announces a successful model paste once after its own commit (active filter %s)",
  async (active) => {
    const model = createLocalRowModel({ rows, columns, quickFilter });
    const pasteAnnouncement = vi.fn(() => "Pasted one cell");
    render(
      <PretableSurface
        {...props}
        model={model}
        messages={{ pasteAnnouncement }}
      />,
    );
    if (active) await submit("Ada");
    const cell = within(grid()).getByText("Ada");
    fireEvent.click(cell);
    fireEvent.paste(cell, { clipboardData: { getData: () => "Carol" } });
    if (active)
      await screen.findByText("0 of 2 rows", {
        selector: "[data-pretable-quick-filter-count]",
      });
    else await within(grid()).findByText("Carol");
    expect(pasteAnnouncement).toHaveBeenCalledExactlyOnceWith({
      cellCount: 1,
      rejectedCount: 0,
      clipped: { rows: 0, columns: 0 },
    });
  },
);
