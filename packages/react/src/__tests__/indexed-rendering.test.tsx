// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, expectTypeOf, test, vi } from "vitest";

import {
  createColumnHelper,
  createLocalRowModel,
  GROUP_COLUMN_ID,
  type PretableRowModel,
  type PretableRowModelSnapshot,
  type PretableIndexedFocusRef,
} from "@pretable/core";

import {
  PretableSurface,
  type PretableSurfaceGrid,
  type PretableSurfaceRowsProps,
} from "../pretable-surface";
import type { PretableColumnValue } from "../types";
import * as rowHeight from "../row-height";

type Row = {
  id: number;
  group: string;
  name: string;
  quantity: number;
  price: number;
};

const column = createColumnHelper<Row>();
const columns = [
  column.accessor("group", { type: "text" }),
  column.accessor("name", { type: "text" }),
  column.accessor("quantity", { type: "number", editable: true }),
  column.accessor("price", { type: "number" }),
] as const;

const rows: readonly Row[] = Array.from({ length: 100_000 }, (_, index) => ({
  id: index,
  group: `g${Math.floor(index / 10)}`,
  name: `row ${index}`,
  quantity: index,
  price: index / 10,
}));

type Model = PretableRowModel<Row, number, typeof columns>;

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((accept, decline) => {
    resolve = accept;
    reject = decline;
  });
  return { promise, reject, resolve };
}

function quantityCell(view: ReturnType<typeof render>, rowId = 0) {
  return view.container.querySelector<HTMLElement>(
    `[data-pretable-row-id="${rowId}"] [data-pretable-column-id="quantity"]`,
  )!;
}

async function commitQuantity(view: ReturnType<typeof render>, value: string) {
  await waitFor(() => expect(quantityCell(view)).toBeTruthy());
  fireEvent.doubleClick(quantityCell(view));
  const input = await view.findByRole("textbox");
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key: "Enter" });
}

function poisonUnboundedReads(model: Model, maxSpan = 256) {
  const range = vi.fn(
    (
      snapshot: PretableRowModelSnapshot<Row, number, typeof columns>,
      start: number,
      end: number,
    ) => {
      if (end - start > maxSpan) {
        throw new Error(`unbounded range read: ${start}..${end}`);
      }
      return snapshot.range(start, end);
    },
  );
  const parentGroupOf = vi.fn(
    (
      snapshot: PretableRowModelSnapshot<Row, number, typeof columns>,
      ref: Parameters<typeof snapshot.parentGroupOf>[0],
    ) => snapshot.parentGroupOf(ref),
  );
  const dataIndexOf = vi.fn(
    (
      snapshot: PretableRowModelSnapshot<Row, number, typeof columns>,
      ref: Parameters<typeof snapshot.dataIndexOf>[0],
    ) => snapshot.dataIndexOf(ref),
  );
  let sourceState = model.getState();
  let wrappedState: ReturnType<Model["getState"]> | undefined;
  const wrapState = () => {
    const state = model.getState();
    if (state === sourceState && wrappedState !== undefined)
      return wrappedState;
    sourceState = state;
    const snapshot = state.snapshot;
    const delegate =
      <TArgs extends unknown[], TResult>(
        operation: (...args: TArgs) => TResult,
      ) =>
      (...args: TArgs): TResult =>
        operation.apply(snapshot, args);
    wrappedState = {
      ...state,
      snapshot: {
        revision: snapshot.revision,
        sourceRowCount: snapshot.sourceRowCount,
        visibleRowCount: snapshot.visibleRowCount,
        visibleDataRowCount: snapshot.visibleDataRowCount,
        query: snapshot.query,
        expansion: snapshot.expansion,
        rowAt: delegate(snapshot.rowAt),
        range: (start: number, end: number) => range(snapshot, start, end),
        indexOf: delegate(snapshot.indexOf),
        dataIndexOf: (ref) => dataIndexOf(snapshot, ref),
        dataRowAt: delegate(snapshot.dataRowAt),
        firstDataRow: delegate(snapshot.firstDataRow),
        lastDataRow: delegate(snapshot.lastDataRow),
        nextDataRow: delegate(snapshot.nextDataRow),
        previousDataRow: delegate(snapshot.previousDataRow),
        parentGroupOf: (ref) => parentGroupOf(snapshot, ref),
        nearestVisibleRef: delegate(snapshot.nearestVisibleRef),
        isGroupExpanded: delegate(snapshot.isGroupExpanded),
      },
    };
    return wrappedState;
  };
  const boundMethods = new Map<PropertyKey, unknown>();
  const spy = new Proxy(model, {
    get(target, key) {
      if (key === "getState") return wrapState;
      if (boundMethods.has(key)) return boundMethods.get(key);
      const value = Reflect.get(target, key, target);
      if (typeof value !== "function") return value;
      const bound = value.bind(target);
      boundMethods.set(key, bound);
      return bound;
    },
  }) as Model;
  return { dataIndexOf, model: spy, parentGroupOf, range };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("indexed PretableSurface", () => {
  test("explicit-model query transitions update grouped presentation columns", async () => {
    const owned = createLocalRowModel({ rows: rows.slice(0, 20), columns });
    const view = render(
      <PretableSurface
        ariaLabel="explicit grouped presentation"
        model={owned}
        overscan={0}
        viewportHeight={168}
      />,
    );
    const headerIds = () =>
      [...view.container.querySelectorAll("[data-pretable-header-cell]")].map(
        (cell) => cell.getAttribute("data-pretable-column-id"),
      );

    await expect
      .poll(headerIds)
      .toEqual(["group", "name", "quantity", "price"]);
    act(() => {
      owned.setQuery({
        filters: [],
        sort: [],
        rowGroups: [{ columnId: "group" }],
      });
    });
    await expect.poll(() => view.queryByRole("treegrid")).toBeInTheDocument();
    await expect
      .poll(headerIds)
      .toEqual([GROUP_COLUMN_ID, "name", "quantity", "price"]);

    act(() => {
      owned.setQuery({ filters: [], sort: [], rowGroups: [] });
    });
    await expect
      .poll(headerIds)
      .toEqual(["group", "name", "quantity", "price"]);
    owned.dispose();
  }, 30_000);

  test("a schema column revealed after initial grouping keeps auto width", async () => {
    const owned = createLocalRowModel({
      rows: rows.slice(0, 20),
      columns,
      query: {
        filters: [],
        sort: [],
        rowGroups: [{ columnId: "group" }],
      },
    });
    const view = render(
      <PretableSurface
        ariaLabel="initially grouped presentation"
        model={owned}
        overscan={0}
        viewportHeight={168}
      />,
    );
    await expect
      .poll(() =>
        view.container.querySelector(
          `[data-pretable-header-cell][data-pretable-column-id="${GROUP_COLUMN_ID}"]`,
        ),
      )
      .toBeTruthy();

    act(() => {
      owned.setQuery({ filters: [], sort: [], rowGroups: [] });
    });
    const revealed = await waitFor(() => {
      const cell = view.container.querySelector<HTMLElement>(
        '[data-pretable-header-cell][data-pretable-column-id="group"]',
      );
      expect(cell).toBeTruthy();
      return cell!;
    });

    expect(revealed.style.width).toBe("140px");
    owned.dispose();
  });

  test("controlled query transitions update grouped presentation columns", async () => {
    const emptyQuery = { filters: [], sort: [], rowGroups: [] } as const;
    const groupedQuery = {
      filters: [],
      sort: [],
      rowGroups: [{ columnId: "group" }],
    } as const;
    const Harness = (props: { readonly grouped: boolean }) => (
      <PretableSurface
        ariaLabel="controlled grouped presentation"
        columns={columns}
        getRowId={(row) => row.id}
        onQueryChange={() => undefined}
        overscan={0}
        query={props.grouped ? groupedQuery : emptyQuery}
        rows={rows.slice(0, 20)}
        viewportHeight={168}
      />
    );
    const view = render(<Harness grouped={false} />);
    const headerIds = () =>
      [...view.container.querySelectorAll("[data-pretable-header-cell]")].map(
        (cell) => cell.getAttribute("data-pretable-column-id"),
      );

    await expect
      .poll(headerIds)
      .toEqual(["group", "name", "quantity", "price"]);
    view.rerender(<Harness grouped />);
    await expect
      .poll(headerIds)
      .toEqual([GROUP_COLUMN_ID, "name", "quantity", "price"]);
    await expect
      .poll(
        () =>
          view.container.querySelectorAll("[data-pretable-group-row]").length,
      )
      .toBeGreaterThan(0);

    view.rerender(<Harness grouped={false} />);
    await expect
      .poll(headerIds)
      .toEqual(["group", "name", "quantity", "price"]);
  });

  test("public rows-mode callbacks preserve numeric IDs and column values", () => {
    expectTypeOf<
      PretableColumnValue<(typeof columns)[2]>
    >().toEqualTypeOf<number>();
    const props: PretableSurfaceRowsProps<Row, number, typeof columns> = {
      ariaLabel: "typed numeric grid",
      columns,
      getRowId: (row) => row.id,
      onFocusChange: (focus) => {
        // Exact, not assignable — and it caught the widening the moment
        // `{kind: "header"}` joined the union, which is the point of writing it
        // this way. The cursor can sit on a column header, so the callback's
        // ref is a `PretableIndexedFocusRef`; a consumer switching on
        // `ref.kind` has three cases to answer.
        expectTypeOf(
          focus.ref,
        ).toEqualTypeOf<PretableIndexedFocusRef<number> | null>();
        expectTypeOf(focus.columnId).toEqualTypeOf<
          | "group"
          | "name"
          | "quantity"
          | "price"
          | "__pretable_group__"
          | "__pretable_row_select__"
          | null
        >();
      },
      onSelectionChange: (selection) => {
        const rowId: number | undefined = selection.ranges[0]?.startRowId;
        const columnId:
          | "group"
          | "name"
          | "quantity"
          | "price"
          | "__pretable_group__"
          | "__pretable_row_select__"
          | undefined = selection.ranges[0]?.startColumnId;
        void rowId;
        void columnId;
      },
      onTelemetryChange: (telemetry) => {
        expectTypeOf(telemetry.selectedRowId).toEqualTypeOf<number | null>();
      },
      renderBodyCell: (input) => {
        expectTypeOf(input.rowId).toEqualTypeOf<number>();
        if (input.columnId === "quantity") {
          const value: number = input.value;
          void value;
        }
        return null;
      },
      rows: rows.slice(0, 1),
      state: {
        focus: {
          ref: { kind: "data", rowId: 0 },
          columnId: "quantity",
        },
        selection: {
          ranges: [
            {
              startRowId: 0,
              endRowId: 0,
              startColumnId: "quantity",
              endColumnId: "quantity",
            },
          ],
          anchor: { rowId: 0, columnId: "quantity" },
        },
      },
      viewportHeight: 168,
    };

    expect(props.state?.focus?.ref).toEqual({ kind: "data", rowId: 0 });
  });

  test("controlled selection preserves numeric row ID zero", async () => {
    const onSelectedRowIdChange = vi.fn();
    render(
      <PretableSurface
        ariaLabel="controlled zero selection"
        columns={columns}
        getRowId={(row: Row) => row.id}
        onSelectedRowIdChange={onSelectedRowIdChange}
        rows={rows.slice(0, 1)}
        state={{
          selection: {
            ranges: [
              {
                startRowId: 0,
                endRowId: 0,
                startColumnId: "group",
                endColumnId: "price",
              },
            ],
            anchor: { rowId: 0, columnId: "group" },
          },
        }}
        viewportHeight={168}
      />,
    );

    await waitFor(() => expect(onSelectedRowIdChange).toHaveBeenCalledWith(0));
  });

  test("rendering, measurement, telemetry, selection, focus, activation and announcements stay bounded", async () => {
    const owned = createLocalRowModel({ rows: rows.slice(0, 1_000), columns });
    const guarded = poisonUnboundedReads(owned);
    const onTelemetryChange = vi.fn();
    const onRowActivate = vi.fn();
    const measure = vi.spyOn(rowHeight, "measureRenderedRowHeight");
    let grid: PretableSurfaceGrid<Row, number, typeof columns> | null = null;

    const view = render(
      <PretableSurface
        ariaLabel="indexed grid"
        model={guarded.model}
        onRowActivate={onRowActivate}
        onGridReady={(next) => {
          grid = next;
        }}
        onTelemetryChange={onTelemetryChange}
        overscan={0}
        rowSelectionColumn={{ enabled: true }}
        viewportHeight={168}
      />,
    );

    await waitFor(() => expect(guarded.range).toHaveBeenCalled(), {
      timeout: 1_000,
    });
    await waitFor(
      () => expect(view.getAllByTestId("pretable-row")).toHaveLength(4),
      { timeout: 15_000 },
    );
    expect(guarded.range).toHaveBeenCalled();
    expect(measure.mock.calls.length).toBeLessThanOrEqual(12);
    expect(onTelemetryChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        rowModelRowCount: 1_000,
        renderedRowCount: 4,
      }),
    );

    const firstCell = view.container.querySelector<HTMLElement>(
      '[data-pretable-row-id="0"] [data-pretable-column-id="name"]',
    )!;
    act(() => {
      grid!.setFocus({
        ref: { kind: "data", rowId: 1 },
        columnId: "name",
      });
      grid!.setFocus({
        ref: { kind: "data", rowId: 0 },
        columnId: "name",
      });
    });
    await waitFor(() => expect(document.activeElement).toBe(firstCell));

    fireEvent.doubleClick(quantityCell(view, 0));
    expect(await view.findByRole("textbox")).toBeInTheDocument();
    fireEvent.keyDown(view.getByRole("textbox"), { key: "Escape" });

    fireEvent.click(firstCell);
    onRowActivate.mockClear();
    fireEvent.keyDown(firstCell, { key: "Enter" });
    expect(onRowActivate).toHaveBeenCalledWith(
      expect.objectContaining({ rowId: 0, rowIndex: 0 }),
    );
    onRowActivate.mockClear();
    fireEvent.keyDown(firstCell, { key: "ArrowDown", shiftKey: true });
    fireEvent.keyDown(firstCell, { key: "Enter" });
    expect(onRowActivate).toHaveBeenCalledWith(
      expect.objectContaining({ rowId: 1, rowIndex: 1 }),
    );

    fireEvent.click(view.getByRole("checkbox", { name: "Select all rows" }));
    await waitFor(() =>
      expect(view.getByRole("status")).toHaveTextContent("All rows selected"),
    );
    expect(
      guarded.range.mock.calls.every(([, start, end]) => end - start <= 256),
    ).toBe(true);

    view.unmount();
    owned.dispose();
  }, 20_000);

  test("far-span copy announcements use indexed counts without reading the span", async () => {
    const owned = createLocalRowModel({ rows, columns });
    const guarded = poisonUnboundedReads(owned);
    let grid: PretableSurfaceGrid<Row, number, typeof columns> | null = null;
    const view = render(
      <PretableSurface
        ariaLabel="bounded announcement grid"
        model={guarded.model}
        onCopy={() => ({ text: "custom" })}
        copyToClipboard={() => undefined}
        onGridReady={(next) => {
          grid = next;
        }}
        overscan={0}
        viewportHeight={168}
      />,
    );
    await waitFor(() => expect(quantityCell(view)).toBeTruthy(), {
      timeout: 15_000,
    });
    act(() => {
      grid!.setFocus({
        ref: { kind: "data", rowId: 0 },
        columnId: "name",
      });
      grid!.setSelection({
        rows: { kind: "explicit", rowIds: new Set() },
        ranges: [
          {
            start: { rowId: 0, columnId: "name" },
            end: { rowId: 99_999, columnId: "name" },
          },
        ],
        anchor: { rowId: 0, columnId: "name" },
      });
    });
    fireEvent.keyDown(view.getByRole("grid"), { key: "c", metaKey: true });
    await waitFor(() =>
      expect(view.getByRole("status")).toHaveTextContent(
        "100000 rows × 1 columns copied",
      ),
    );
    expect(
      guarded.range.mock.calls.every(([, start, end]) => end - start <= 256),
    ).toBe(true);
    owned.dispose();
  }, 60_000);

  test("shift-checking a 100k row span is one bounded symbolic selection", async () => {
    const owned = createLocalRowModel({ rows, columns });
    const guarded = poisonUnboundedReads(owned);
    const onRowSelectionChange = vi.fn();
    let grid: PretableSurfaceGrid<Row, number, typeof columns> | null = null;
    const view = render(
      <PretableSurface
        ariaLabel="bounded row range selection"
        model={guarded.model}
        onGridReady={(next) => {
          grid = next;
        }}
        onRowSelectionChange={onRowSelectionChange}
        overscan={0}
        rowSelectionColumn={{ enabled: true }}
        viewportHeight={168}
      />,
    );
    const rowCheckbox = (rowId: number) =>
      view.container.querySelector<HTMLElement>(
        `[data-pretable-row-id="${rowId}"] button[data-pretable-row-select]`,
      );
    await waitFor(() => expect(rowCheckbox(0)).toBeTruthy(), {
      timeout: 15_000,
    });
    fireEvent.click(rowCheckbox(0)!);

    act(() => grid!.scrollToRow(99_999));
    await waitFor(() => expect(rowCheckbox(99_999)).toBeTruthy(), {
      timeout: 15_000,
    });
    const listener = vi.fn();
    const unsubscribe = grid!.subscribe(listener);
    onRowSelectionChange.mockClear();
    guarded.dataIndexOf.mockClear();

    fireEvent.click(rowCheckbox(99_999)!, { shiftKey: true });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(onRowSelectionChange).not.toHaveBeenCalled();
    const selectedRows = grid!.getState().selection.rows;
    expect(selectedRows.kind).toBe("explicit");
    if (selectedRows.kind !== "explicit") throw new Error("expected explicit");
    expect(Array.from(selectedRows.ranges ?? [])).toEqual([
      { startRowId: 0, endRowId: 99_999 },
    ]);
    expect(
      view.getByRole("checkbox", { name: "Select all rows" }),
    ).toHaveAttribute("aria-checked", "true");
    expect(
      guarded.range.mock.calls.every(([, start, end]) => end - start <= 256),
    ).toBe(true);
    expect(guarded.dataIndexOf.mock.calls.length).toBeGreaterThan(0);
    expect(guarded.dataIndexOf.mock.calls.length).toBeLessThan(64);

    unsubscribe();
    view.unmount();
    owned.dispose();
  }, 60_000);

  test("group parent focus, collapse and scroll-to-row use indexed lookups", async () => {
    const owned = createLocalRowModel({
      rows: rows.slice(0, 100),
      columns,
      initialExpansion: { kind: "expanded" },
      query: {
        filters: [],
        sort: [],
        rowGroups: [{ columnId: "group" }],
      },
    });
    const guarded = poisonUnboundedReads(owned, 16);
    let grid: unknown;
    const view = render(
      <PretableSurface
        ariaLabel="grouped indexed grid"
        model={guarded.model}
        onGridReady={(next) => {
          grid = next;
        }}
        overscan={0}
        viewportHeight={168}
      />,
    );

    await waitFor(() =>
      expect(
        view.container.querySelector("[data-pretable-group-row]"),
      ).toBeTruthy(),
    );
    const imperative = grid as {
      setFocus(focus: {
        ref: { kind: "data"; rowId: number };
        columnId: "name";
      }): void;
      moveFocus(movement: "parent"): void;
      scrollToRow(rowId: number): void;
    };
    act(() => {
      imperative.setFocus({
        ref: { kind: "data", rowId: 0 },
        columnId: "name",
      });
      imperative.moveFocus("parent");
    });
    expect(guarded.parentGroupOf).toHaveBeenCalledWith(expect.anything(), {
      kind: "data",
      rowId: 0,
    });

    fireEvent.click(view.getAllByRole("button", { name: /^Collapse / })[0]!);
    const firstRow = owned.getState().snapshot.rowAt(0);
    expect(firstRow?.kind).toBe("group");
    if (firstRow?.kind !== "group") throw new Error("expected group row");
    expect(owned.getState().snapshot.isGroupExpanded(firstRow.groupId)).toBe(
      false,
    );

    act(() => imperative.scrollToRow(99));
    await waitFor(() =>
      expect(view.getByRole("treegrid").scrollTop).toBeGreaterThan(0),
    );
    view.unmount();
    owned.dispose();
  });

  test("rows-mode editing saves until the accepted rows proposal reconciles", async () => {
    const gate = deferred();
    const onRowChange = vi.fn((change: unknown) => {
      void change;
      return gate.promise;
    });
    let grid: {
      rowModel: Model;
    } | null = null;
    const initial = [rows[0]!];
    const props = {
      ariaLabel: "controlled edit grid",
      columns,
      getRowId: (row: Row) => row.id,
      onGridReady: (next: { rowModel: Model }) => {
        grid = next;
      },
      onRowChange,
      overscan: 0,
      viewportHeight: 168,
    } as const;
    const view = render(<PretableSurface {...props} rows={initial} />);
    await commitQuantity(view, "41");
    await waitFor(() => expect(onRowChange).toHaveBeenCalledOnce());
    const beforeRevision = grid!.rowModel.getState().snapshot.revision;
    expect(view.getByRole("textbox")).toHaveAttribute("aria-busy", "true");
    expect(onRowChange.mock.calls[0]![0]).toMatchObject({
      rowId: 0,
      changes: { quantity: 41 },
    });

    await act(async () => gate.resolve());
    expect(view.getByRole("textbox")).toHaveAttribute("aria-busy", "true");
    expect(grid!.rowModel.getState().snapshot.revision).toBe(beforeRevision);

    view.rerender(
      <PretableSurface {...props} rows={[{ ...initial[0]!, quantity: 41 }]} />,
    );
    await waitFor(() => expect(view.queryByRole("textbox")).toBeNull());
    expect(grid!.rowModel.getState().snapshot.revision).toBeGreaterThan(
      beforeRevision,
    );
  });

  test("rows-mode synchronous reconciliation closes the saving editor", async () => {
    function Harness() {
      const [controlledRows, setControlledRows] = React.useState([rows[0]!]);
      return (
        <PretableSurface
          ariaLabel="synchronous controlled edit grid"
          columns={columns}
          getRowId={(row: Row) => row.id}
          onRowChange={(change) => {
            setControlledRows((current) =>
              current.map((row) =>
                row.id === change.rowId ? { ...row, ...change.changes } : row,
              ),
            );
          }}
          overscan={0}
          rows={controlledRows}
          viewportHeight={168}
        />
      );
    }

    const view = render(<Harness />);
    await commitQuantity(view, "45");
    // Reconciliation can close the editor before the measured row renders the new value.
    await waitFor(() => {
      expect(view.queryByRole("textbox")).toBeNull();
      expect(quantityCell(view)).toHaveTextContent("45");
    });
  });

  test("rows-mode rejection restores the draft with an error and no revision", async () => {
    const gate = deferred();
    const onRowChange = vi.fn((change: unknown) => {
      void change;
      return gate.promise;
    });
    let grid: { rowModel: Model } | null = null;
    const view = render(
      <PretableSurface
        ariaLabel="rejected controlled edit grid"
        columns={columns}
        getRowId={(row: Row) => row.id}
        onGridReady={(next) => {
          grid = next as { rowModel: Model };
        }}
        onRowChange={onRowChange}
        overscan={0}
        rows={[rows[0]!]}
        viewportHeight={168}
      />,
    );
    await commitQuantity(view, "42");
    await waitFor(() => expect(onRowChange).toHaveBeenCalledOnce());
    const beforeRevision = grid!.rowModel.getState().snapshot.revision;
    await act(async () => gate.reject(new Error("desk rejected")));
    await waitFor(() =>
      expect(view.getByRole("textbox")).toHaveAttribute("aria-invalid", "true"),
    );
    expect(view.getByRole("textbox")).toHaveValue("42");
    expect(view.getByText("desk rejected")).toBeInTheDocument();
    expect(grid!.rowModel.getState().snapshot.revision).toBe(beforeRevision);
  });

  test("explicit-model editing gates one transaction behind beforeRowChange", async () => {
    const owned = createLocalRowModel({ rows: [rows[0]!], columns });
    const gate = deferred();
    const beforeRowChange = vi.fn((changes: readonly unknown[]) => {
      void changes;
      return gate.promise;
    });
    const view = render(
      <PretableSurface
        ariaLabel="explicit edit grid"
        beforeRowChange={beforeRowChange}
        model={owned}
        overscan={0}
        viewportHeight={168}
      />,
    );
    const beforeRevision = owned.getState().snapshot.revision;
    await commitQuantity(view, "43");
    await waitFor(() => expect(beforeRowChange).toHaveBeenCalledOnce());
    expect(beforeRowChange.mock.calls[0]![0]).toHaveLength(1);
    expect(view.getByRole("textbox")).toHaveAttribute("aria-busy", "true");
    expect(owned.getState().snapshot.revision).toBe(beforeRevision);

    await act(async () => gate.resolve());
    await waitFor(() => expect(view.queryByRole("textbox")).toBeNull());
    expect(owned.getState().snapshot.revision).toBe(beforeRevision + 1);
    expect(owned.getState().snapshot.dataRowAt(0)?.row.quantity).toBe(43);
    owned.dispose();
  });

  test("explicit-model editing discards a gated transaction after cancel", async () => {
    const owned = createLocalRowModel({ rows: [rows[0]!], columns });
    const gate = deferred();
    let surfaceGrid:
      PretableSurfaceGrid<Row, number, typeof columns> | undefined;
    const view = render(
      <PretableSurface
        ariaLabel="cancelled explicit edit grid"
        beforeRowChange={() => gate.promise}
        model={owned}
        onGridReady={(next) => {
          surfaceGrid = next;
        }}
        overscan={0}
        viewportHeight={168}
      />,
    );
    const beforeRevision = owned.getState().snapshot.revision;
    await commitQuantity(view, "43");
    await waitFor(() =>
      expect(view.getByRole("textbox")).toHaveAttribute("aria-busy", "true"),
    );

    act(() => surfaceGrid!.cancelEdit());
    await act(async () => gate.resolve());

    expect(owned.getState().snapshot.revision).toBe(beforeRevision);
    expect(owned.getState().snapshot.dataRowAt(0)?.row.quantity).toBe(0);
    owned.dispose();
  });

  test("explicit-model editing never lets an older gate overwrite a newer edit", async () => {
    const owned = createLocalRowModel({ rows: [rows[0]!], columns });
    const firstGate = deferred();
    const secondGate = deferred();
    const gates = [firstGate, secondGate];
    let call = 0;
    let surfaceGrid:
      PretableSurfaceGrid<Row, number, typeof columns> | undefined;
    const view = render(
      <PretableSurface
        ariaLabel="superseded explicit edit grid"
        beforeRowChange={() => gates[call++]!.promise}
        model={owned}
        onGridReady={(next) => {
          surfaceGrid = next;
        }}
        overscan={0}
        viewportHeight={168}
      />,
    );
    const beforeRevision = owned.getState().snapshot.revision;
    await commitQuantity(view, "43");
    await waitFor(() => expect(call).toBe(1));
    act(() => surfaceGrid!.cancelEdit());
    await commitQuantity(view, "44");
    await waitFor(() => expect(call).toBe(2));

    await act(async () => secondGate.resolve());
    await waitFor(() =>
      expect(owned.getState().snapshot.dataRowAt(0)?.row.quantity).toBe(44),
    );
    await act(async () => firstGate.resolve());

    expect(owned.getState().snapshot.revision).toBe(beforeRevision + 1);
    expect(owned.getState().snapshot.dataRowAt(0)?.row.quantity).toBe(44);
    owned.dispose();
  });

  test("explicit-model editing discards a gated transaction after unmount", async () => {
    const owned = createLocalRowModel({ rows: [rows[0]!], columns });
    const gate = deferred();
    const view = render(
      <PretableSurface
        ariaLabel="unmounted explicit edit grid"
        beforeRowChange={() => gate.promise}
        model={owned}
        overscan={0}
        viewportHeight={168}
      />,
    );
    const beforeRevision = owned.getState().snapshot.revision;
    await commitQuantity(view, "43");
    await waitFor(() =>
      expect(view.getByRole("textbox")).toHaveAttribute("aria-busy", "true"),
    );

    view.unmount();
    await act(async () => gate.resolve());

    expect(owned.getState().snapshot.revision).toBe(beforeRevision);
    expect(owned.getState().snapshot.dataRowAt(0)?.row.quantity).toBe(0);
    owned.dispose();
  });

  test("explicit-model editing discards a gated transaction after model replacement", async () => {
    const first = createLocalRowModel({ rows: [rows[0]!], columns });
    const second = createLocalRowModel({ rows: [rows[0]!], columns });
    const gate = deferred();
    const view = render(
      <PretableSurface
        ariaLabel="replaced explicit edit grid"
        beforeRowChange={() => gate.promise}
        model={first}
        overscan={0}
        viewportHeight={168}
      />,
    );
    const firstRevision = first.getState().snapshot.revision;
    const secondRevision = second.getState().snapshot.revision;
    await commitQuantity(view, "43");
    await waitFor(() =>
      expect(view.getByRole("textbox")).toHaveAttribute("aria-busy", "true"),
    );

    view.rerender(
      <PretableSurface
        ariaLabel="replaced explicit edit grid"
        beforeRowChange={() => gate.promise}
        model={second}
        overscan={0}
        viewportHeight={168}
      />,
    );
    await act(async () => gate.resolve());

    expect(first.getState().snapshot.revision).toBe(firstRevision);
    expect(first.getState().snapshot.dataRowAt(0)?.row.quantity).toBe(0);
    expect(second.getState().snapshot.revision).toBe(secondRevision);
    expect(second.getState().snapshot.dataRowAt(0)?.row.quantity).toBe(0);
    first.dispose();
    second.dispose();
  });

  test("explicit-model rejection keeps the revision and restores edit error state", async () => {
    const owned = createLocalRowModel({ rows: [rows[0]!], columns });
    const gate = deferred();
    const beforeRowChange = vi.fn((changes: readonly unknown[]) => {
      void changes;
      return gate.promise;
    });
    const view = render(
      <PretableSurface
        ariaLabel="rejected explicit edit grid"
        beforeRowChange={beforeRowChange}
        model={owned}
        overscan={0}
        viewportHeight={168}
      />,
    );
    const beforeRevision = owned.getState().snapshot.revision;
    await commitQuantity(view, "44");
    await waitFor(() => expect(beforeRowChange).toHaveBeenCalledOnce());
    await act(async () => gate.reject(new Error("server rejected")));
    await waitFor(() =>
      expect(view.getByRole("textbox")).toHaveAttribute("aria-invalid", "true"),
    );
    expect(view.getByRole("textbox")).toHaveValue("44");
    expect(view.getByText("server rejected")).toBeInTheDocument();
    expect(owned.getState().snapshot.revision).toBe(beforeRevision);
    owned.dispose();
  });

  test("explicit-model async validation survives an unrelated streaming transaction", async () => {
    let finishValidation!: (result: true | string) => void;
    const asyncColumns = [
      column.accessor("quantity", {
        type: "number",
        editable: true,
        validate: () =>
          new Promise<true | string>((resolve) => {
            finishValidation = resolve;
          }),
      }),
    ] as const;
    const owned = createLocalRowModel({
      rows: [rows[0]!],
      columns: asyncColumns,
    });
    const view = render(
      <PretableSurface
        ariaLabel="streaming validation grid"
        model={owned}
        overscan={0}
        viewportHeight={168}
      />,
    );
    await commitQuantity(view, "43");
    await waitFor(() =>
      expect(view.getByRole("textbox")).toHaveAttribute("aria-busy", "true"),
    );

    act(() => {
      owned.applyTransaction({
        update: [{ id: 0, changes: { price: 1 } }],
      });
    });
    await act(async () => finishValidation("streaming rejection"));

    expect(view.getByRole("alert")).toHaveTextContent("streaming rejection");
    expect(view.getByRole("textbox")).toBeInTheDocument();
    owned.dispose();
  });

  test("copy and paste read only the selected/output spans", async () => {
    const owned = createLocalRowModel({ rows: rows.slice(0, 1_000), columns });
    const guarded = poisonUnboundedReads(owned, 16);
    const copyToClipboard = vi.fn();
    const beforeRowChange = vi.fn();
    const view = render(
      <PretableSurface
        ariaLabel="clipboard indexed grid"
        model={guarded.model}
        beforeRowChange={beforeRowChange}
        copyToClipboard={copyToClipboard}
        overscan={0}
        viewportHeight={168}
      />,
    );
    await waitFor(
      () => expect(view.getAllByTestId("pretable-row")).toHaveLength(4),
      { timeout: 15_000 },
    );
    const cell = view.container.querySelector<HTMLElement>(
      '[data-pretable-row-id="0"] [data-pretable-column-id="quantity"]',
    )!;
    fireEvent.click(cell);
    fireEvent.keyDown(cell, { key: "c", metaKey: true });
    await waitFor(() => expect(copyToClipboard).toHaveBeenCalledOnce());

    fireEvent.paste(view.getByRole("grid"), {
      clipboardData: { getData: () => "41\n42\n43" },
    });
    await waitFor(() => expect(beforeRowChange).toHaveBeenCalledOnce());
    expect(beforeRowChange.mock.calls[0]![0]).toHaveLength(3);
    expect(
      guarded.range.mock.calls.every(([, start, end]) => end - start <= 16),
    ).toBe(true);
    view.unmount();
    owned.dispose();
  }, 20_000);

  test("explicit paste cannot commit to a replaced model after its gate resolves in layout", async () => {
    const gate = deferred();
    const beforeRowChange = vi.fn(() => gate.promise);
    const first = createLocalRowModel({ rows: rows.slice(0, 3), columns });
    const replacement = createLocalRowModel({
      rows: rows.slice(0, 3),
      columns,
    });
    const Harness = (props: {
      readonly current: Model;
      readonly resolveInLayout?: () => void;
    }) => {
      const { current, resolveInLayout } = props;
      React.useLayoutEffect(() => {
        resolveInLayout?.();
      }, [resolveInLayout]);
      return (
        <PretableSurface
          ariaLabel="paste replacement race"
          beforeRowChange={beforeRowChange}
          model={current}
          overscan={0}
          viewportHeight={168}
        />
      );
    };
    const view = render(<Harness current={first} />);
    await waitFor(() => expect(quantityCell(view)).toBeTruthy());
    fireEvent.click(quantityCell(view));
    fireEvent.paste(view.getByRole("grid"), {
      clipboardData: { getData: () => "41" },
    });
    await waitFor(() => expect(beforeRowChange).toHaveBeenCalledOnce());
    const firstRevision = first.getState().snapshot.revision;
    const replacementRevision = replacement.getState().snapshot.revision;

    view.rerender(
      <Harness current={replacement} resolveInLayout={gate.resolve} />,
    );
    await act(async () => Promise.resolve());

    expect(first.getState().snapshot.revision).toBe(firstRevision);
    expect(replacement.getState().snapshot.revision).toBe(replacementRevision);
    first.dispose();
    replacement.dispose();
  });

  test("explicit paste cannot commit after unmount when its gate resolves in layout", async () => {
    const gate = deferred();
    const beforeRowChange = vi.fn(() => gate.promise);
    const owned = createLocalRowModel({ rows: rows.slice(0, 3), columns });
    const Harness = (props: {
      readonly show: boolean;
      readonly resolveInLayout?: () => void;
    }) => {
      const { resolveInLayout, show } = props;
      React.useLayoutEffect(() => {
        resolveInLayout?.();
      }, [resolveInLayout]);
      return show ? (
        <PretableSurface
          ariaLabel="paste unmount race"
          beforeRowChange={beforeRowChange}
          model={owned}
          overscan={0}
          viewportHeight={168}
        />
      ) : null;
    };
    const view = render(<Harness show />);
    await waitFor(() => expect(quantityCell(view)).toBeTruthy());
    fireEvent.click(quantityCell(view));
    fireEvent.paste(view.getByRole("grid"), {
      clipboardData: { getData: () => "41" },
    });
    await waitFor(() => expect(beforeRowChange).toHaveBeenCalledOnce());
    const revision = owned.getState().snapshot.revision;

    view.rerender(<Harness show={false} resolveInLayout={gate.resolve} />);
    await act(async () => Promise.resolve());

    expect(owned.getState().snapshot.revision).toBe(revision);
    owned.dispose();
  });

  test("windowGap telemetry reports the unsupplied tail past the loaded window, and clears inside it", async () => {
    const onTelemetryChange = vi.fn();
    // Dataset index 500..529 is loaded (30 rows); 500 unsupplied rows sit
    // before the window and 470 (1_000 total - 530 covered) sit after it.
    const windowedRows = rows.slice(500, 530);
    const view = render(
      <PretableSurface
        ariaLabel="windowed grid"
        columns={columns}
        getRowId={(row) => row.id}
        onQueryChange={() => undefined}
        onTelemetryChange={onTelemetryChange}
        overscan={0}
        processing={{ filter: "external", sort: "external" }}
        query={{ filters: [], sort: [], rowGroups: [] }}
        resultMeta={{
          total: { kind: "exact", count: 1_000 },
          window: { start: 500, hasMore: true },
        }}
        rows={windowedRows}
        viewportHeight={168}
      />,
    );

    await waitFor(() => expect(onTelemetryChange).toHaveBeenCalled());
    const lastCall = () =>
      onTelemetryChange.mock.calls[onTelemetryChange.mock.calls.length - 1]![0];

    const viewport = view.getByRole("grid", { name: "windowed grid" });

    // Scroll deep into the trailing gap: the loaded window's 30 rows plus
    // its leading 500-row spacer end well before the bottom of the full
    // 1_000-row, 44px-per-row scroll extent (44_000px).
    fireEvent.scroll(viewport, { target: { scrollTop: 43_832 } });
    await waitFor(() =>
      expect(lastCall().windowGap).toEqual({
        direction: "after",
        rowCount: 470,
      }),
    );

    // Scroll back to the top of the loaded window (dataset row 500, at
    // 500 * 44px): fully inside the supplied range, so the gap clears.
    onTelemetryChange.mockClear();
    fireEvent.scroll(viewport, { target: { scrollTop: 500 * 44 } });
    await waitFor(() => expect(onTelemetryChange).toHaveBeenCalled());
    expect(lastCall().windowGap).toBeUndefined();

    view.unmount();
  });

  test("windowGap telemetry reports no gap before the first row layout plan", async () => {
    // The mount-time twin of the staleness below, pointing the other way.
    // Between the first rows committing and the row layout controller's first
    // plan there is no geometry at all: `renderSnapshot.totalHeight` is 0 and
    // `rowMetrics` is the empty index. A boundary derived by subtracting a
    // fresh `resultMeta` row count from that zero lands at a NEGATIVE pixel,
    // so every viewport reads as past the window and a grid nobody has
    // scrolled reports an "after" gap — observed in production on
    // /docs/server-data/windowing, where a handler following the documented
    // contract spent four requests at mount.
    //
    // Asserted at the moment it happens, not merely at the end: a test that
    // only checked the settled state could not see this at all.
    const telemetry: {
      readonly totalHeight: number;
      readonly windowGap: unknown;
    }[] = [];
    const onTelemetryChange = vi.fn(
      (next: { totalHeight: number; windowGap?: unknown }) => {
        telemetry.push({
          totalHeight: next.totalHeight,
          windowGap: next.windowGap,
        });
      },
    );
    // A prefix window — 30 loaded rows at dataset index 0, 970 unsupplied
    // rows after them — so the leading edge is not in play and only the
    // "after" check can fire. This is the shape the docs example mounts in.
    const view = render(
      <PretableSurface
        ariaLabel="windowed grid mount"
        columns={columns}
        getRowId={(row) => row.id}
        onQueryChange={() => undefined}
        onTelemetryChange={onTelemetryChange}
        overscan={0}
        processing={{ filter: "external", sort: "external" }}
        query={{ filters: [], sort: [], rowGroups: [] }}
        resultMeta={{
          total: { kind: "exact", count: 1_000 },
          window: { start: 0, hasMore: true },
        }}
        rows={rows.slice(0, 30)}
        viewportHeight={168}
      />,
    );

    // The grid must actually reach a laid-out state, or every assertion below
    // is about a component that never rendered.
    await waitFor(() =>
      expect(telemetry.some((entry) => entry.totalHeight > 0)).toBe(true),
    );

    // ...and it must actually have passed through the unlaid-out state, or
    // the guard below is vacuous.
    expect(telemetry.some((entry) => entry.totalHeight === 0)).toBe(true);
    expect(telemetry.filter((entry) => entry.totalHeight === 0)).toEqual(
      telemetry
        .filter((entry) => entry.totalHeight === 0)
        .map((entry) => ({ ...entry, windowGap: undefined })),
    );
    // Nobody scrolled: no gap is reported at any point during mount.
    expect(telemetry.map((entry) => entry.windowGap)).toEqual(
      telemetry.map(() => undefined),
    );

    view.unmount();
  });

  test("windowGap telemetry reports no gap while the row layout plan is older than the rows", async () => {
    // The production sequence, and the one that actually cost the requests:
    // the grid mounts with nothing loaded, so the row layout controller plans
    // for an EMPTY model, and the plan that first block of rows lands against
    // is that empty one — `modelRevision` is not null, it is simply older
    // than the rows. Its geometry says the loaded rows end at pixel 0, so any
    // viewport is past the window and an "after" gap is reported for a grid
    // nobody has scrolled.
    //
    // Distinguishing this from "no plan at all" matters: both publish
    // `totalHeight: 0`, so the instrumentation that found this could not tell
    // them apart, and a guard written for the second state alone leaves this
    // one firing.
    const telemetry: {
      readonly loadedRowCount: number;
      readonly totalHeight: number;
      readonly windowGap: unknown;
    }[] = [];
    const onTelemetryChange = (next: {
      loadedRowCount: number;
      totalHeight: number;
      windowGap?: unknown;
    }) => {
      telemetry.push({
        loadedRowCount: next.loadedRowCount,
        totalHeight: next.totalHeight,
        windowGap: next.windowGap,
      });
    };
    const NOTHING_LOADED: readonly Row[] = [];
    const Harness = (props: { readonly block: readonly Row[] | null }) => (
      <PretableSurface
        ariaLabel="windowed grid streaming"
        columns={columns}
        getRowId={(row) => row.id}
        onQueryChange={() => undefined}
        onTelemetryChange={onTelemetryChange}
        overscan={0}
        processing={{ filter: "external", sort: "external" }}
        query={{ filters: [], sort: [], rowGroups: [] }}
        resultMeta={
          props.block === null
            ? {
                total: { kind: "unknown" },
                window: { start: 0, hasMore: false },
              }
            : {
                total: { kind: "exact", count: 1_000 },
                window: { start: 0, hasMore: true },
              }
        }
        rows={props.block ?? NOTHING_LOADED}
        viewportHeight={168}
      />
    );

    const view = render(<Harness block={null} />);
    await waitFor(() => expect(telemetry.length).toBeGreaterThan(0));

    // The first block arrives: 30 rows at dataset index 0, with 970 rows of
    // population after them.
    telemetry.length = 0;
    view.rerender(<Harness block={rows.slice(0, 30)} />);
    await waitFor(() =>
      expect(
        telemetry.some(
          (entry) => entry.loadedRowCount === 30 && entry.totalHeight > 0,
        ),
      ).toBe(true),
    );

    // Before the synchronous bulk mount (layout-core's no-retained-state
    // replacement path), the block landed against the EMPTY plan and this
    // asserted that stale commit existed — rows loaded, `totalHeight` 0 — so
    // the no-gap check below could not pass vacuously. The bulk path now
    // rebuilds and publishes the plan synchronously inside the same commit,
    // so rows and their geometry arrive together and the stale interval is
    // gone from the mount sequence. Pin THAT instead: no commit ever shows
    // loaded rows against the empty plan. The no-gap assertion below is still
    // exercised across the whole sequence, including the pre-load commits the
    // `waitFor` above observed.
    expect(
      telemetry.some(
        (entry) => entry.loadedRowCount === 30 && entry.totalHeight === 0,
      ),
    ).toBe(false);
    // Nobody scrolled, so no gap is reported at any point.
    expect(telemetry.map((entry) => entry.windowGap)).toEqual(
      telemetry.map(() => undefined),
    );

    view.unmount();
  });

  test("windowGap stays silent when the plan matches the prop but not the model", async () => {
    // The suppression's model-count clause (`plannedRowCount !==
    // rowModelSnapshot.sourceRowCount` in pretable-surface.tsx) is the ONLY
    // guard left in one production interval. Every rendered row is measured,
    // which makes the next rows replacement COOPERATIVE: the plan keeps
    // drawing the OLD block while the model has already ingested the NEW one.
    // The prop-count clause covers that interval too — until the consumer
    // flips `rows` back to the old block before the rebuild publishes. Now
    // prop and plan agree again (the `loadedRowCount` clause passes) while
    // the model still holds the new set, and without the model-count clause
    // the gap arithmetic mixes the stale plan's boundary with the model's
    // trailing count into an "after" gap about no window anybody committed.
    const telemetry: {
      readonly loadedRowCount: number;
      readonly totalHeight: number;
      readonly windowGap: unknown;
    }[] = [];
    const onTelemetryChange = (next: {
      loadedRowCount: number;
      totalHeight: number;
      windowGap?: unknown;
    }) => {
      telemetry.push({
        loadedRowCount: next.loadedRowCount,
        totalHeight: next.totalHeight,
        windowGap: next.windowGap,
      });
    };
    const Harness = (props: { readonly block: readonly Row[] }) => (
      <PretableSurface
        ariaLabel="windowed grid stale model"
        columns={columns}
        getRowId={(row) => row.id}
        onQueryChange={() => undefined}
        onTelemetryChange={onTelemetryChange}
        overscan={0}
        processing={{ filter: "external", sort: "external" }}
        query={{ filters: [], sort: [], rowGroups: [] }}
        resultMeta={{
          total: { kind: "exact", count: 1_000 },
          window: { start: 0, hasMore: true },
        }}
        rows={props.block}
        viewportHeight={168}
      />
    );
    const blockA = rows.slice(0, 10);
    const blockB = rows.slice(0, 30);

    const view = render(<Harness block={blockA} />);
    await waitFor(() =>
      expect(
        telemetry.some(
          (entry) => entry.loadedRowCount === 10 && entry.totalHeight > 0,
        ),
      ).toBe(true),
    );
    const steadyTotalA = telemetry[telemetry.length - 1]!.totalHeight;

    // Scroll so the body viewport's bottom edge passes block A's loaded
    // extent (10 rows x 44px = 440px; 400 + the 132px body viewport = 532px
    // > 440px). At A's steady state that is a GENUINE "after" gap — the
    // positive control that the gap machinery works against exactly this
    // geometry, so the silence asserted below is the clause's doing, not a
    // viewport that never reached the boundary.
    const viewport = view.getByRole("grid", {
      name: "windowed grid stale model",
    });
    fireEvent.scroll(viewport, { target: { scrollTop: 400 } });
    await waitFor(() =>
      expect(telemetry[telemetry.length - 1]!.windowGap).toEqual({
        direction: "after",
        rowCount: 990,
      }),
    );

    // Both rerenders in one synchronous block: the cooperative rebuild's
    // first slice is a macrotask, so the second rerender lands while the
    // 30-row replacement is still active and the plan still draws block A —
    // including the render where the prop has already flipped back (prop 10,
    // plan 10, model 30), which only the model-count clause suppresses.
    telemetry.length = 0;
    view.rerender(<Harness block={blockB} />);
    view.rerender(<Harness block={blockA} />);

    // The stale interval this test exists for has to have happened, or the
    // silence assertion below is vacuous: the model ingested the 30-row block
    // while the plan still drew the 10-row one. A synchronous (bulk) rebuild
    // here would mean the measured-base seeding failed.
    expect(
      telemetry.some(
        (entry) =>
          entry.loadedRowCount === 30 && entry.totalHeight === steadyTotalA,
      ),
    ).toBe(true);
    // No commit in the stale interval ever agreed on one window, so every one
    // of them stays silent — even though the stale boundary (440px) sits
    // above the scrolled viewport's bottom (468px) and the model's trailing
    // count (970) is begging to be reported. (Block A's own steady states
    // legitimately report their gap — see the control above — so the filter
    // keys on the model count that defines the interval.)
    const staleEntries = telemetry.filter(
      (entry) => entry.loadedRowCount === 30,
    );
    expect(staleEntries.map((entry) => entry.windowGap)).toEqual(
      staleEntries.map(() => undefined),
    );

    view.unmount();
  });

  test("windowGap telemetry refreshes from a resultMeta-only update without a rows/viewport change", async () => {
    const onTelemetryChange = vi.fn();
    const windowedRows = rows.slice(500, 530);
    const Harness = (props: { readonly total: number }) => (
      <PretableSurface
        ariaLabel="windowed grid stale"
        columns={columns}
        getRowId={(row) => row.id}
        onQueryChange={() => undefined}
        onTelemetryChange={onTelemetryChange}
        overscan={0}
        processing={{ filter: "external", sort: "external" }}
        query={{ filters: [], sort: [], rowGroups: [] }}
        resultMeta={{
          total: { kind: "exact", count: props.total },
          window: { start: 500, hasMore: true },
        }}
        rows={windowedRows}
        viewportHeight={168}
      />
    );

    const view = render(<Harness total={1_000} />);
    await waitFor(() => expect(onTelemetryChange).toHaveBeenCalled());
    const lastCall = () =>
      onTelemetryChange.mock.calls[onTelemetryChange.mock.calls.length - 1]![0];

    const viewport = view.getByRole("grid", { name: "windowed grid stale" });
    // 30_000px is past the loaded window's true end (leading 500 rows +
    // 30 loaded rows = 530 * 44px = 23_320px) but nowhere near either
    // candidate scroll extent below, so it stays a valid "past the window"
    // position across the resultMeta change this test makes.
    fireEvent.scroll(viewport, { target: { scrollTop: 30_000 } });
    await waitFor(() =>
      expect(lastCall().windowGap).toEqual({
        direction: "after",
        rowCount: 470,
      }),
    );

    // resultMeta.total shrinks from 1_000 to 531 (only one row past the
    // loaded window now), but `rows` and the viewport do not change, so the
    // row layout controller does not replan — it replans on a
    // scroll/viewport/column/row-model change and is deliberately ignorant of
    // `resultMeta`. That is still true, and it no longer matters: the gap's
    // pixel boundary is now the plan's OWN published geometry
    // (`leadingHeight` + the loaded rows' height = 23_320px), a quantity that
    // does not depend on the total at all, so a fresh `resultMeta` cannot
    // disagree with it. Only the reported COUNT comes from `resultMeta`, and
    // it is fresh (1).
    //
    // This test used to assert the opposite. Until this fix the boundary was
    // reconstructed as `renderSnapshot.totalHeight - trailingRows *
    // rowHeightPx`, which subtracts a fresh row count from a stale pixel
    // total: 44_000 - 1*44 = 43_956px, nowhere near the true 23_320px, so the
    // still-past-the-window viewport at 30_168px read as *inside* the window
    // and the gap vanished until the next replan.
    //
    // Asserted over EVERY call rather than the last one: a fix that merely
    // scheduled a replan would still publish one stale, gapless telemetry
    // frame first, and the consumer acts on the frames, not on the settled
    // state.
    onTelemetryChange.mockClear();
    view.rerender(<Harness total={531} />);
    await waitFor(() => expect(onTelemetryChange).toHaveBeenCalled());
    expect(
      onTelemetryChange.mock.calls.map(
        (call) => (call[0] as { windowGap?: unknown }).windowGap,
      ),
    ).toEqual(
      onTelemetryChange.mock.calls.map(() => ({
        direction: "after",
        rowCount: 1,
      })),
    );

    // And a replan-triggering event does not change the answer: with the plan
    // fresh, `totalHeight - trailingRows * rowHeightPx` and
    // `leadingHeight + loaded height` are the same number by construction
    // (`planViewport` builds the total as leading + loaded + trailing), so the
    // two paths agree.
    onTelemetryChange.mockClear();
    fireEvent.scroll(viewport, { target: { scrollTop: 30_001 } });
    await waitFor(() =>
      expect(lastCall().windowGap).toEqual({ direction: "after", rowCount: 1 }),
    );

    view.unmount();
  });
});
