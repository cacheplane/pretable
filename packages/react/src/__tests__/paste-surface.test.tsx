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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GROUP_COLUMN_ID } from "@pretable/core";

import type { PastePayload } from "../paste";
import {
  PretableSurface,
  type PretableSurfaceGrid,
  type PretableSurfaceMessages,
} from "../pretable-surface";
import type { PretableSurfaceState } from "../use-pretable";
import type { PretableColumn } from "../types";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

interface Row extends Record<string, unknown> {
  id: string;
  name: string;
  note: string;
  locked: string;
  qty: number;
}

const ROWS: Row[] = [
  { id: "r1", name: "Ada", note: "n1", locked: "L1", qty: 1 },
  { id: "r2", name: "Linus", note: "n2", locked: "L2", qty: 2 },
  { id: "r3", name: "Grace", note: "n3", locked: "L3", qty: 3 },
];

// Column order matters for the geometry assertions: name, note, locked, qty.
const COLUMNS: PretableColumn<Row>[] = [
  { id: "name", header: "Name", editable: true },
  { id: "note", header: "Note", editable: true },
  { id: "locked", header: "Locked", editable: false },
  { id: "qty", header: "Qty", type: "number", editable: true },
];

function cellSelection(rowId: string, columnId: string): PretableSurfaceState {
  return {
    focus: { ref: { kind: "data", rowId }, columnId },
    selection: {
      ranges: [
        {
          startRowId: rowId,
          endRowId: rowId,
          startColumnId: columnId,
          endColumnId: columnId,
        },
      ],
      anchor: { rowId, columnId },
    },
  };
}

function rangeSelection(
  startRowId: string,
  endRowId: string,
  startColumnId: string,
  endColumnId: string,
): PretableSurfaceState {
  return {
    focus: {
      ref: { kind: "data", rowId: startRowId },
      columnId: startColumnId,
    },
    selection: {
      ranges: [{ startRowId, endRowId, startColumnId, endColumnId }],
      anchor: { rowId: startRowId, columnId: startColumnId },
    },
  };
}

interface HarnessOpts {
  columns?: PretableColumn<Row>[];
  rows?: Row[];
  state?: PretableSurfaceState;
  onPaste?: (payload: PastePayload<Row>) => void | Promise<void>;
  onGridReady?: (
    grid: PretableSurfaceGrid<Row, string, readonly PretableColumn<Row>[]>,
  ) => void;
  messages?: PretableSurfaceMessages;
}

type Grid =
  NonNullable<HarnessOpts["onGridReady"]> extends (grid: infer TGrid) => void
    ? TGrid
    : never;

function moveColumn(grid: Grid, columnId: string, toIndex: number) {
  const ids = grid.getState().columnLayout.map((entry) => entry.id);
  const from = ids.indexOf(columnId);
  if (from < 0) return;
  const next = [...ids];
  const [moved] = next.splice(from, 1);
  if (moved === undefined) return;
  next.splice(toIndex, 0, moved);
  grid.setColumnOrder(next);
}

function renderPasteGrid(opts: HarnessOpts = {}) {
  return render(
    <PretableSurface<Row>
      ariaLabel="paste-grid"
      columns={opts.columns ?? COLUMNS}
      getRowId={(row) => row.id}
      messages={opts.messages}
      onGridReady={opts.onGridReady}
      onPaste={opts.onPaste}
      overscan={0}
      rows={opts.rows ?? ROWS}
      state={opts.state}
      viewportHeight={300}
    />,
  );
}

/** Column ids in the order the header row actually renders them. */
function visualColumnOrder(): (string | null)[] {
  return Array.from(grid().querySelectorAll("[data-pretable-header-cell]")).map(
    (el) => el.getAttribute("data-pretable-column-id"),
  );
}

/**
 * jsdom 29 ships neither `ClipboardEvent` nor `DataTransfer`, so a paste event
 * is a plain bubbling/cancelable `Event` carrying a minimal `clipboardData`
 * stub — exactly the surface of the API the listener reads.
 */
function makePasteEvent(text: string): Event {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: {
      getData: (type: string) => (type === "text/plain" ? text : ""),
    },
  });
  return event;
}

function firePaste(target: Element, text: string): Event {
  const event = makePasteEvent(text);
  fireEvent(target, event);
  return event;
}

function grid(): HTMLElement {
  return screen.getByRole("grid");
}

async function flush(): Promise<void> {
  // The gate resolves over a handful of microtask ticks (parse → editable →
  // validate → onPaste); a macrotask turn drains all of them.
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("PretableSurface paste", () => {
  // Firefox fires copy and paste at the text selection, or at the body, unless
  // a text field has focus. A focused cell is not one.
  describe("when the browser aims the paste outside the grid", () => {
    it("pastes at the focused cell, and listeners on the way see one event", async () => {
      const onPaste = vi.fn();
      const onPasteCapture = vi.fn();
      const seenByDocument = vi.fn();
      render(
        <div onPasteCapture={onPasteCapture}>
          <PretableSurface<Row>
            ariaLabel="paste-grid"
            columns={COLUMNS}
            getRowId={(row) => row.id}
            onPaste={onPaste}
            rows={ROWS}
            viewportHeight={300}
          />
        </div>,
      );
      document.addEventListener("paste", seenByDocument);
      const cell = screen.getByText("n2").closest<HTMLElement>("[role]")!;
      fireEvent.click(cell);
      act(() => cell.focus());

      const event = firePaste(document.body, "new");
      await flush();
      document.removeEventListener("paste", seenByDocument);

      expect(onPaste).toHaveBeenCalledTimes(1);
      expect(onPaste.mock.calls[0]![0].cells).toMatchObject([
        { rowId: "r2", columnId: "note", value: "new" },
      ]);
      expect(onPasteCapture).toHaveBeenCalledTimes(1);
      expect(seenByDocument).toHaveBeenCalledTimes(1);
      expect(event.defaultPrevented).toBe(true);
    });

    it("leaves the paste alone while focus is elsewhere", async () => {
      const onPaste = vi.fn();
      renderPasteGrid({ onPaste, state: cellSelection("r1", "name") });
      act(() => (document.activeElement as HTMLElement).blur());

      const event = firePaste(document.body, "new");
      await flush();

      expect(onPaste).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(false);
    });

    it.each([
      ["an input", <input key="o" data-testid="outside" />],
      ["a textarea", <textarea key="o" data-testid="outside" />],
      [
        "an editable region",
        <div key="o" contentEditable data-testid="outside" tabIndex={0} />,
      ],
    ])("leaves a paste into %s beside the grid alone", async (_, field) => {
      const onPaste = vi.fn();
      render(
        <>
          {field}
          <PretableSurface<Row>
            ariaLabel="paste-grid"
            columns={COLUMNS}
            getRowId={(row) => row.id}
            onPaste={onPaste}
            rows={ROWS}
            state={cellSelection("r1", "name")}
            viewportHeight={300}
          />
        </>,
      );
      const outside = screen.getByTestId("outside");
      const cell = screen.getByText("n2").closest<HTMLElement>("[role]")!;
      fireEvent.click(cell);
      act(() => cell.focus());
      act(() => outside.focus());
      expect(outside).toHaveFocus();
      const seen = vi.fn();
      outside.addEventListener("paste", seen);

      const events = [
        firePaste(outside, "mine"),
        firePaste(document.body, "mine"),
      ];
      await flush();

      expect(seen).toHaveBeenCalledTimes(1);
      expect(onPaste).not.toHaveBeenCalled();
      expect(events.some((event) => event.defaultPrevented)).toBe(false);
    });

    it("pastes only into the grid that has focus", async () => {
      const pastes = [vi.fn(), vi.fn()];
      render(
        <>
          {pastes.map((onPaste, index) => (
            <PretableSurface<Row>
              key={index}
              ariaLabel={`grid-${index}`}
              columns={COLUMNS}
              getRowId={(row) => row.id}
              onPaste={onPaste}
              rows={ROWS}
              viewportHeight={300}
            />
          ))}
        </>,
      );
      const focusCell = (index: number) => {
        const cell = within(screen.getByRole("grid", { name: `grid-${index}` }))
          .getByText("n2")
          .closest<HTMLElement>("[role]")!;
        fireEvent.click(cell);
        act(() => cell.focus());
      };
      focusCell(0);
      focusCell(1);
      firePaste(document.body, "second");
      await flush();
      expect(pastes.map((paste) => paste.mock.calls.length)).toEqual([0, 1]);
      focusCell(0);
      firePaste(document.body, "first");
      await flush();
      expect(pastes.map((paste) => paste.mock.calls.length)).toEqual([1, 1]);
    });

    it("leaves a paste into an open cell editor to the editor", async () => {
      const onPaste = vi.fn();
      renderPasteGrid({ state: cellSelection("r1", "name"), onPaste });
      const cell = within(screen.getAllByRole("row")[1]!).getAllByRole(
        "gridcell",
      )[0]!;
      fireEvent.keyDown(cell, { key: "Enter" });
      const input = screen.getByRole("textbox");
      expect(input).toHaveFocus();
      const seen = vi.fn();
      input.addEventListener("paste", seen);

      const events = [
        firePaste(input, "mine"),
        firePaste(document.body, "mine"),
      ];
      await flush();

      expect(seen.mock.calls[0]![0]).toBe(events[0]);
      expect(onPaste).not.toHaveBeenCalled();
      expect(events.some((event) => event.defaultPrevented)).toBe(false);
    });

    it("stops listening when the grid unmounts", () => {
      const add = vi.spyOn(document, "addEventListener");
      const remove = vi.spyOn(document, "removeEventListener");
      const { unmount } = renderPasteGrid({ onPaste: vi.fn() });
      const added = add.mock.calls.filter(([type]) => type === "paste");
      unmount();
      expect(added.length).toBeGreaterThan(0);
      expect(
        remove.mock.calls.filter(([type]) => type === "paste"),
      ).toHaveLength(added.length);
    });
  });

  it("trims user-entered date text before validating canonical values", async () => {
    const onPaste = vi.fn();
    const raw = [
      "2026-08-06",
      "",
      "1785974400000",
      "2026-08-06T00:00:00Z",
      "2026-8-6",
      "2026-02-30",
      " 2026-08-06",
      "2026-08-06 ",
      "   ",
    ];
    const rows = raw.map((_, index) => ({
      id: `r${index + 1}`,
      name: "",
      note: "",
      locked: "",
      qty: 0,
      due: null,
    }));
    renderPasteGrid({
      rows,
      columns: [{ id: "due", type: "date", editable: true }],
      state: cellSelection("r1", "due"),
      onPaste,
    });

    firePaste(grid(), raw.join("\n"));
    await flush();

    const payload = onPaste.mock.calls[0]![0] as PastePayload<Row>;
    expect(payload.cells.map((cell) => cell.value)).toEqual([
      "2026-08-06",
      null,
      "2026-08-06",
      "2026-08-06",
      null,
    ]);
    expect(payload.rejected).toEqual(
      raw.slice(2, 6).map((value, index) => ({
        rowId: `r${index + 3}`,
        columnId: "due",
        raw: value,
        reason: "invalid",
        message: "Use YYYY-MM-DD",
      })),
    );
  });

  it("does not treat formatted date copy text as canonical paste input", async () => {
    const onPaste = vi.fn();
    renderPasteGrid({
      rows: [
        {
          ...ROWS[0]!,
          due: "2026-08-11",
        },
      ],
      columns: [
        {
          id: "due",
          type: "date",
          editable: true,
          dateFormat: { dateStyle: "medium" },
        },
      ],
      state: cellSelection("r1", "due"),
      onPaste,
    });
    expect(grid()).toHaveTextContent("Aug 11, 2026");

    firePaste(grid(), "Aug 11, 2026");
    await flush();

    const payload = onPaste.mock.calls[0]![0] as PastePayload<Row>;
    expect(payload.cells).toEqual([]);
    expect(payload.rejected).toEqual([
      {
        rowId: "r1",
        columnId: "due",
        raw: "Aug 11, 2026",
        reason: "invalid",
        message: "Use YYYY-MM-DD",
      },
    ]);
  });

  it("keeps one paste listener while streaming rows publish", async () => {
    const addListener = vi.spyOn(HTMLElement.prototype, "addEventListener");
    const removeListener = vi.spyOn(
      HTMLElement.prototype,
      "removeEventListener",
    );
    const onPaste = vi.fn();
    const view = renderPasteGrid({
      state: cellSelection("r1", "name"),
      onPaste,
    });

    const pasteAddsBefore = addListener.mock.calls.filter(
      ([type]) => type === "paste",
    ).length;
    view.rerender(
      <PretableSurface<Row>
        ariaLabel="paste-grid"
        columns={COLUMNS}
        getRowId={(row) => row.id}
        onPaste={onPaste}
        overscan={0}
        rows={ROWS.map((row) =>
          row.id === "r1" ? { ...row, name: "Ada updated" } : row,
        )}
        state={cellSelection("r1", "name")}
        viewportHeight={300}
      />,
    );

    await waitFor(() => expect(grid()).toHaveTextContent("Ada updated"));
    expect(
      addListener.mock.calls.filter(([type]) => type === "paste"),
    ).toHaveLength(pasteAddsBefore);
    expect(
      removeListener.mock.calls.filter(([type]) => type === "paste"),
    ).toHaveLength(0);
  }, 30_000);

  it("fires onPaste once with the anchored block's cells", async () => {
    const onPaste = vi.fn();
    renderPasteGrid({ state: cellSelection("r1", "name"), onPaste });

    const event = firePaste(grid(), "x\ty\nz\tw");
    await flush();

    expect(onPaste).toHaveBeenCalledTimes(1);
    const payload = onPaste.mock.calls[0]![0] as PastePayload<Row>;
    expect(
      payload.cells.map((c) => [c.rowId, c.columnId, c.raw, c.value]),
    ).toEqual([
      ["r1", "name", "x", "x"],
      ["r1", "note", "y", "y"],
      ["r2", "name", "z", "z"],
      ["r2", "note", "w", "w"],
    ]);
    expect(payload.cells[0]!.row).toEqual(ROWS[0]);
    expect(payload.rejected).toEqual([]);
    expect(payload.source).toEqual({ rows: 2, columns: 2 });
    expect(payload.clipped).toEqual({ rows: 0, columns: 0 });
    // Handled ⇒ the browser must not also paste into the page.
    expect(event.defaultPrevented).toBe(true);
  });

  it("coerces through the column's type: a number column yields a number", async () => {
    const onPaste = vi.fn();
    renderPasteGrid({ state: cellSelection("r1", "qty"), onPaste });

    firePaste(grid(), "42");
    await flush();

    const payload = onPaste.mock.calls[0]![0] as PastePayload<Row>;
    expect(payload.cells).toHaveLength(1);
    expect(payload.cells[0]!.value).toBe(42);
    expect(payload.cells[0]!.raw).toBe("42");
  });

  it("keeps pasted numbers raw when the editable column formats currency", async () => {
    const onPaste = vi.fn();
    renderPasteGrid({
      columns: [
        ...COLUMNS.slice(0, 3),
        {
          id: "qty",
          header: "Qty",
          type: "number",
          editable: true,
          numberFormat: { style: "currency", currency: "USD" },
        },
      ],
      state: cellSelection("r1", "qty"),
      onPaste,
    });

    firePaste(grid(), "3.5");
    await flush();

    const payload = onPaste.mock.calls[0]![0] as PastePayload<Row>;
    expect(payload.cells).toHaveLength(1);
    expect(payload.cells[0]!.raw).toBe("3.5");
    expect(payload.cells[0]!.value).toBe(3.5);
    expect(typeof payload.cells[0]!.value).toBe("number");
  });

  it("prefers the column's parseEditValue and receives the edit input", async () => {
    const onPaste = vi.fn();
    const parseEditValue = vi.fn((raw: string) => Number(raw) * 10);
    renderPasteGrid({
      columns: [
        ...COLUMNS.slice(0, 3),
        {
          id: "qty",
          header: "Qty",
          type: "number",
          editable: true,
          parseEditValue,
        },
      ],
      state: cellSelection("r1", "qty"),
      onPaste,
    });

    firePaste(grid(), "4");
    await flush();

    expect(parseEditValue).toHaveBeenCalledWith(
      "4",
      expect.objectContaining({
        rowId: "r1",
        columnId: "qty",
        row: ROWS[0],
        value: 1,
      }),
    );
    const payload = onPaste.mock.calls[0]![0] as PastePayload<Row>;
    expect(payload.cells[0]!.value).toBe(40);
  });

  it("rejects a cell whose parseEditValue throws, applying its neighbours", async () => {
    const onPaste = vi.fn();
    renderPasteGrid({
      columns: [
        { id: "name", header: "Name", editable: true },
        {
          id: "note",
          header: "Note",
          editable: true,
          parseEditValue: (raw: string) => {
            if (raw === "boom") throw new Error("nope");
            return raw;
          },
        },
        ...COLUMNS.slice(2),
      ],
      state: cellSelection("r1", "name"),
      onPaste,
    });

    firePaste(grid(), "keep\tboom");
    await flush();

    const payload = onPaste.mock.calls[0]![0] as PastePayload<Row>;
    expect(payload.cells.map((c) => c.columnId)).toEqual(["name"]);
    expect(payload.rejected).toEqual([
      {
        rowId: "r1",
        columnId: "note",
        raw: "boom",
        reason: "invalid",
        message: "nope",
      },
    ]);
  });

  it("rejects a non-editable column's cells while the rest apply", async () => {
    const onPaste = vi.fn();
    renderPasteGrid({ state: cellSelection("r1", "note"), onPaste });

    firePaste(grid(), "N\tL");
    await flush();

    const payload = onPaste.mock.calls[0]![0] as PastePayload<Row>;
    expect(payload.cells.map((c) => [c.columnId, c.value])).toEqual([
      ["note", "N"],
    ]);
    expect(payload.rejected).toEqual([
      {
        rowId: "r1",
        columnId: "locked",
        raw: "L",
        reason: "not-editable",
      },
    ]);
  });

  it("gates on editable BEFORE coercing, so a read-only column never reports a parse complaint", async () => {
    const onPaste = vi.fn();
    const parseEditValue = vi.fn((raw: string) => raw);
    renderPasteGrid({
      columns: [
        { id: "name", header: "Name", editable: true },
        { id: "note", header: "Note", editable: false, parseEditValue },
        COLUMNS[2]!,
        // A number column nobody can write: "xyz" would fail the built-in
        // parse, but the cell is unwritable, so that is not the reason.
        { id: "qty", header: "Qty", type: "number", editable: false },
      ],
      state: cellSelection("r1", "note"),
      onPaste,
    });

    firePaste(grid(), "abc\tL\txyz");
    await flush();

    const payload = onPaste.mock.calls[0]![0] as PastePayload<Row>;
    expect(payload.cells).toEqual([]);
    // Every reason is "not-editable", and none carries a coercion message.
    expect(payload.rejected).toEqual([
      { rowId: "r1", columnId: "note", raw: "abc", reason: "not-editable" },
      { rowId: "r1", columnId: "locked", raw: "L", reason: "not-editable" },
      { rowId: "r1", columnId: "qty", raw: "xyz", reason: "not-editable" },
    ]);
    // Coercion is skipped entirely for cells that cannot be written.
    expect(parseEditValue).not.toHaveBeenCalled();
  });

  it("contains a throwing editable or validate to the cell that threw", async () => {
    const onPaste = vi.fn();
    renderPasteGrid({
      columns: [
        {
          id: "name",
          header: "Name",
          editable: (input) => {
            if (input.rowId === "r2") throw new Error("editable blew up");
            return true;
          },
        },
        {
          id: "note",
          header: "Note",
          editable: true,
          validate: (value: unknown) => {
            if (value === "kaboom") throw new Error("validate blew up");
            return true;
          },
        },
        ...COLUMNS.slice(2),
      ],
      state: cellSelection("r1", "name"),
      onPaste,
    });

    firePaste(grid(), "ok\tkaboom\nboom\tfine");
    await flush();

    // One flaky predicate costs its own cell, not the whole paste.
    expect(onPaste).toHaveBeenCalledTimes(1);
    const payload = onPaste.mock.calls[0]![0] as PastePayload<Row>;
    expect(payload.cells.map((c) => [c.rowId, c.columnId, c.value])).toEqual([
      ["r1", "name", "ok"],
      ["r2", "note", "fine"],
    ]);
    expect(payload.rejected).toEqual([
      {
        rowId: "r1",
        columnId: "note",
        raw: "kaboom",
        reason: "invalid",
        message: "validate blew up",
      },
      {
        rowId: "r2",
        columnId: "name",
        raw: "boom",
        reason: "invalid",
        message: "editable blew up",
      },
    ]);
  });

  it("rejects a cell whose validate returns a message, applying the rest", async () => {
    const onPaste = vi.fn();
    renderPasteGrid({
      columns: [
        { id: "name", header: "Name", editable: true },
        {
          id: "note",
          header: "Note",
          editable: true,
          validate: (value: unknown) =>
            value === "bad" ? "no bad values" : true,
        },
        ...COLUMNS.slice(2),
      ],
      state: cellSelection("r1", "note"),
      onPaste,
    });

    firePaste(grid(), "bad\ngood");
    await flush();

    const payload = onPaste.mock.calls[0]![0] as PastePayload<Row>;
    expect(payload.cells.map((c) => [c.rowId, c.value])).toEqual([
      ["r2", "good"],
    ]);
    expect(payload.rejected).toEqual([
      {
        rowId: "r1",
        columnId: "note",
        raw: "bad",
        reason: "invalid",
        message: "no bad values",
      },
    ]);
  });

  it("awaits async editable and async validate", async () => {
    const onPaste = vi.fn();
    renderPasteGrid({
      columns: [
        {
          id: "name",
          header: "Name",
          // Async predicate: must be awaited, never truthiness-tested.
          editable: async (input) => Promise.resolve(input.rowId !== "r2"),
          validate: async (value: unknown) =>
            Promise.resolve(value === "no" ? "async says no" : true),
        },
        ...COLUMNS.slice(1),
      ],
      state: cellSelection("r1", "name"),
      onPaste,
    });

    firePaste(grid(), "yes\nblocked\nno");
    await flush();

    expect(onPaste).toHaveBeenCalledTimes(1);
    const payload = onPaste.mock.calls[0]![0] as PastePayload<Row>;
    expect(payload.cells.map((c) => [c.rowId, c.value])).toEqual([
      ["r1", "yes"],
    ]);
    expect(payload.rejected).toEqual([
      { rowId: "r2", columnId: "name", raw: "blocked", reason: "not-editable" },
      {
        rowId: "r3",
        columnId: "name",
        raw: "no",
        reason: "invalid",
        message: "async says no",
      },
    ]);
  });

  it("tiles the block across an exact-multiple selection", async () => {
    const onPaste = vi.fn();
    renderPasteGrid({
      // Two selected rows, one column; a one-row block repeats down it.
      state: rangeSelection("r1", "r2", "name", "name"),
      onPaste,
    });

    firePaste(grid(), "tile");
    await flush();

    const payload = onPaste.mock.calls[0]![0] as PastePayload<Row>;
    expect(payload.cells.map((c) => [c.rowId, c.columnId, c.value])).toEqual([
      ["r1", "name", "tile"],
      ["r2", "name", "tile"],
    ]);
  });

  it("reports clipped rows and columns when the block overflows", async () => {
    const onPaste = vi.fn();
    renderPasteGrid({ state: cellSelection("r3", "qty"), onPaste });

    firePaste(grid(), "1\t2\n3\t4\n5\t6");
    await flush();

    const payload = onPaste.mock.calls[0]![0] as PastePayload<Row>;
    // Anchored at the last row and last column: 1 cell lands, 2 rows and 1
    // column fall off the edges.
    expect(payload.cells.map((c) => [c.rowId, c.columnId, c.value])).toEqual([
      ["r3", "qty", 1],
    ]);
    expect(payload.clipped).toEqual({ rows: 2, columns: 1 });
    expect(payload.source).toEqual({ rows: 3, columns: 2 });
  });

  // A drag-to-reorder moves columns in the engine; the `columns` prop keeps its
  // declaration order. The block has to follow what the user sees, or it lands
  // in columns they never aimed at.
  it("maps the block onto the columns' visual order after a reorder", async () => {
    const onPaste = vi.fn();
    let captured: Grid | null = null;
    renderPasteGrid({
      state: cellSelection("r1", "note"),
      onPaste,
      onGridReady: (g) => {
        captured = g;
      },
    });
    // name → last. Rendered order is now note, locked, qty, name.
    act(() => {
      moveColumn(captured!, "name", 3);
    });
    expect(visualColumnOrder()).toEqual(["note", "locked", "qty", "name"]);

    // Anchored on the leftmost column, four fields fill the four columns.
    firePaste(grid(), "N\tL\t7\tAda2");
    await flush();

    const payload = onPaste.mock.calls[0]![0] as PastePayload<Row>;
    expect(payload.cells.map((c) => [c.columnId, c.value])).toEqual([
      ["note", "N"],
      ["qty", 7],
      ["name", "Ada2"],
    ]);
    expect(payload.rejected.map((c) => c.columnId)).toEqual(["locked"]);
    expect(payload.clipped).toEqual({ rows: 0, columns: 0 });
  });

  it("clips past the last visual column rather than wrapping to the prop order", async () => {
    const onPaste = vi.fn();
    let captured: Grid | null = null;
    renderPasteGrid({
      state: cellSelection("r1", "name"),
      onPaste,
      onGridReady: (g) => {
        captured = g;
      },
    });
    act(() => {
      moveColumn(captured!, "name", 3);
    });
    expect(visualColumnOrder()).toEqual(["note", "locked", "qty", "name"]);

    // "name" is now the RIGHTMOST column, so only the first field has anywhere
    // to land. Following the prop order instead would write the second field
    // into "note" — the far-left column, nowhere near where the user aimed.
    firePaste(grid(), "Ada2\tstray");
    await flush();

    const payload = onPaste.mock.calls[0]![0] as PastePayload<Row>;
    expect(payload.cells.map((c) => [c.columnId, c.value])).toEqual([
      ["name", "Ada2"],
    ]);
    expect(payload.clipped).toEqual({ rows: 0, columns: 1 });
  });

  it("is inert without an onPaste prop", async () => {
    renderPasteGrid({ state: cellSelection("r1", "name") });

    const event = firePaste(grid(), "x\ty");
    await flush();

    expect(event.defaultPrevented).toBe(false);
  });

  it("ignores empty clipboard text", async () => {
    const onPaste = vi.fn();
    renderPasteGrid({ state: cellSelection("r1", "name"), onPaste });

    const event = firePaste(grid(), "");
    await flush();

    expect(onPaste).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it("ignores a paste with nothing selected or focused", async () => {
    const onPaste = vi.fn();
    renderPasteGrid({ onPaste });

    const event = firePaste(grid(), "x");
    await flush();

    expect(onPaste).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it("ignores a paste while a cell editor input is focused", async () => {
    const onPaste = vi.fn();
    renderPasteGrid({ state: cellSelection("r1", "name"), onPaste });

    const cell = within(screen.getAllByRole("row")[1]!).getAllByRole(
      "gridcell",
    )[0]!;
    fireEvent.keyDown(cell, { key: "Enter" });
    const input = screen.getByRole("textbox");
    expect(document.activeElement).toBe(input);

    // The editor owns its own paste — both when the event targets the input
    // and when it targets the grid root while the input holds focus.
    firePaste(input, "hijack");
    firePaste(grid(), "hijack");
    await flush();

    expect(onPaste).not.toHaveBeenCalled();
  });

  it("ignores a paste while a contenteditable editor is focused", async () => {
    const onPaste = vi.fn();
    renderPasteGrid({
      columns: [
        {
          id: "name",
          header: "Name",
          editable: true,
          // A custom editor is free to be a contenteditable rather than an
          // input — rich-text editors are, and it still owns its own paste.
          renderEditor: () => (
            <div contentEditable data-testid="rich-editor" role="textbox" />
          ),
        },
        ...COLUMNS.slice(1),
      ],
      state: cellSelection("r1", "name"),
      onPaste,
    });

    const cell = within(screen.getAllByRole("row")[1]!).getAllByRole(
      "gridcell",
    )[0]!;
    fireEvent.keyDown(cell, { key: "Enter" });
    const editor = screen.getByTestId("rich-editor");
    editor.focus();
    expect(document.activeElement).toBe(editor);

    firePaste(editor, "hijack");
    firePaste(grid(), "hijack");
    await flush();

    expect(onPaste).not.toHaveBeenCalled();
  });

  // `editable`/`validate` can be async and can call out to a server. A
  // spreadsheet-sized block must not put every cell in flight at once.
  it("gates a large block in bounded batches", async () => {
    const onPaste = vi.fn();
    let inFlight = 0;
    let peak = 0;
    const validate = async (): Promise<true> => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await Promise.resolve();
      inFlight -= 1;
      return true;
    };
    const rows: Row[] = Array.from({ length: 300 }, (_, i) => ({
      id: `r${i}`,
      name: `n${i}`,
      note: `x${i}`,
      locked: "L",
      qty: i,
    }));

    renderPasteGrid({
      columns: [
        { id: "name", header: "Name", editable: true, validate },
        { id: "note", header: "Note", editable: true, validate },
        ...COLUMNS.slice(2),
      ],
      rows,
      state: cellSelection("r0", "name"),
      onPaste,
    });

    // 300 rows x 2 columns = 600 cells, comfortably past the batch size.
    const block = Array.from({ length: 300 }, (_, i) => `a${i}\tb${i}`).join(
      "\n",
    );
    firePaste(grid(), block);
    await flush();

    const payload = onPaste.mock.calls[0]![0] as PastePayload<Row>;
    // Every cell still lands, in row-major order: batching is an execution
    // detail, not a semantic one.
    expect(payload.cells).toHaveLength(600);
    expect(payload.cells[0]!.value).toBe("a0");
    expect(payload.cells[599]!.value).toBe("b299");
    expect(peak).toBeGreaterThan(0);
    expect(peak).toBeLessThanOrEqual(256);
  });

  it("does not cross-fire between two grids on the page", async () => {
    const onPasteA = vi.fn();
    const onPasteB = vi.fn();
    render(
      <>
        <PretableSurface<Row>
          ariaLabel="grid-a"
          columns={COLUMNS}
          getRowId={(row) => row.id}
          onPaste={onPasteA}
          rows={ROWS}
          state={cellSelection("r1", "name")}
          viewportHeight={300}
        />
        <PretableSurface<Row>
          ariaLabel="grid-b"
          columns={COLUMNS}
          getRowId={(row) => row.id}
          onPaste={onPasteB}
          rows={ROWS}
          state={cellSelection("r1", "name")}
          viewportHeight={300}
        />
      </>,
    );

    firePaste(screen.getByRole("grid", { name: "grid-a" }), "only-a");
    await flush();

    expect(onPasteA).toHaveBeenCalledTimes(1);
    expect(onPasteB).not.toHaveBeenCalled();
  });

  it("discards a stale gate when a second paste starts mid-flight", async () => {
    const onPaste = vi.fn();
    let release: (() => void) | null = null;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let call = 0;
    renderPasteGrid({
      columns: [
        {
          id: "name",
          header: "Name",
          editable: true,
          validate: async (): Promise<true> => {
            call += 1;
            if (call === 1) await gate;
            return true;
          },
        },
        ...COLUMNS.slice(1),
      ],
      state: cellSelection("r1", "name"),
      onPaste,
    });

    firePaste(grid(), "first");
    await flush();
    firePaste(grid(), "second");
    await flush();
    release!();
    await flush();

    expect(onPaste).toHaveBeenCalledTimes(1);
    expect(
      (onPaste.mock.calls[0]![0] as PastePayload<Row>).cells[0]!.value,
    ).toBe("second");
  });
});

// ---------------------------------------------------------------------------
// Paste aria-live announcements
//
// The copy/select-all half of this live region is covered in
// pretable-surface.test.tsx's "aria-live announcements" block; these live here
// because they need the paste harness above (clipboard-event stub, editable /
// validate columns, rejection scenarios) rather than that file's.
// ---------------------------------------------------------------------------

const ANNOUNCE_DEBOUNCE_MS = 500;

function liveRegion(view: ReturnType<typeof render>): HTMLElement | null {
  return view.baseElement.querySelector("[data-pretable-live-region]");
}

/**
 * Drain the gate's microtask chain, then run out the announcement debounce.
 *
 * The chain (editable → coerce → validate → onPaste) is all microtasks, so one
 * event-loop break resolves it; `advanceTimersByTimeAsync(0)` is that break
 * under fake timers. Only after it has run does the debounce timer exist, so
 * the two advances cannot be collapsed into one.
 */
async function flushPasteAndAnnounce(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  act(() => {
    vi.advanceTimersByTime(ANNOUNCE_DEBOUNCE_MS);
  });
}

describe("PretableSurface paste announcements", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("announces the cell count for a clean paste", async () => {
    const view = renderPasteGrid({
      state: cellSelection("r1", "name"),
      onPaste: vi.fn(),
    });

    firePaste(grid(), "x\ty\nz\tw");
    await flushPasteAndAnnounce();

    expect(liveRegion(view)).toHaveTextContent("4 cells pasted");
  });

  it("says 'cell', not 'cells', for a single-cell paste", async () => {
    const view = renderPasteGrid({
      state: cellSelection("r1", "name"),
      onPaste: vi.fn(),
    });

    firePaste(grid(), "solo");
    await flushPasteAndAnnounce();

    expect(liveRegion(view)).toHaveTextContent("1 cell pasted");
  });

  it("announces written and rejected counts for a partial paste", async () => {
    // Anchored on `note`: `note` is editable, the next column `locked` is not.
    const view = renderPasteGrid({
      state: cellSelection("r1", "note"),
      onPaste: vi.fn(),
    });

    firePaste(grid(), "x\ty");
    await flushPasteAndAnnounce();

    expect(liveRegion(view)).toHaveTextContent("1 cell pasted, 1 rejected");
  });

  it("announces a wholly rejected paste distinctly from silence", async () => {
    const onPaste = vi.fn();
    const view = renderPasteGrid({
      state: cellSelection("r1", "locked"),
      onPaste,
    });

    firePaste(grid(), "nope");
    await flushPasteAndAnnounce();

    // The payload really is empty — this is the case that would otherwise be
    // indistinguishable from the paste never having been noticed.
    expect((onPaste.mock.calls[0]![0] as PastePayload<Row>).cells).toEqual([]);
    expect(liveRegion(view)).toHaveTextContent("No cells pasted, 1 rejected");
  });

  it("reports that an overflowing paste was clipped", async () => {
    // Anchored at the last row and last column: 1 cell lands, 2 rows and 1
    // column fall off the edges.
    const view = renderPasteGrid({
      state: cellSelection("r3", "qty"),
      onPaste: vi.fn(),
    });

    firePaste(grid(), "1\t2\n3\t4\n5\t6");
    await flushPasteAndAnnounce();

    expect(liveRegion(view)).toHaveTextContent("1 cell pasted, clipped to fit");
  });

  it("announces 'Paste failed' when onPaste throws", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const view = renderPasteGrid({
      state: cellSelection("r1", "name"),
      onPaste: () => {
        throw new Error("boom");
      },
    });

    firePaste(grid(), "x");
    await flushPasteAndAnnounce();

    expect(liveRegion(view)).toHaveTextContent("Paste failed");
    expect(warnSpy).toHaveBeenCalled();
  });

  it("announces 'Paste failed' when onPaste rejects asynchronously", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const view = renderPasteGrid({
      state: cellSelection("r1", "name"),
      onPaste: () => Promise.reject(new Error("boom")),
    });

    firePaste(grid(), "x");
    await flushPasteAndAnnounce();

    expect(liveRegion(view)).toHaveTextContent("Paste failed");
  });

  it("stays silent until onPaste resolves", async () => {
    let release: (() => void) | null = null;
    const applied = new Promise<void>((resolve) => {
      release = resolve;
    });
    const view = renderPasteGrid({
      state: cellSelection("r1", "name"),
      onPaste: () => applied,
    });

    firePaste(grid(), "x");
    await flushPasteAndAnnounce();

    // The consumer has not written anything yet, so there is nothing true to
    // say — announcing here would be a claim the app could still falsify.
    // Asserted on textContent, not toHaveTextContent: the latter is a substring
    // check, and every string contains "".
    expect(liveRegion(view)?.textContent).toBe("");

    release!();
    await flushPasteAndAnnounce();

    expect(liveRegion(view)).toHaveTextContent("1 cell pasted");
  });

  // The staleness guard these two exercise is the one AFTER `onPaste` is
  // awaited, which is reachable only when the supersession happens while
  // `onPaste` itself is in flight — the gate's own between-batches check
  // already catches a paste superseded before that point.
  it("does not announce a paste superseded while its onPaste was in flight", async () => {
    let release: (() => void) | null = null;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let call = 0;
    const view = renderPasteGrid({
      state: cellSelection("r1", "name"),
      onPaste: () => (++call === 1 ? held : undefined),
    });

    // Two cells in the paste that gets superseded, one in the paste that wins,
    // so the two announcements are distinguishable by text.
    firePaste(grid(), "first\nalso");
    await flushPasteAndAnnounce();
    firePaste(grid(), "second");
    await flushPasteAndAnnounce();
    expect(call).toBe(2);
    expect(liveRegion(view)).toHaveTextContent("1 cell pasted");

    // The superseded onPaste finally resolves; it must not talk over the newer
    // paste with its own "2 cells pasted".
    release!();
    await flushPasteAndAnnounce();
    expect(liveRegion(view)?.textContent).toBe("1 cell pasted");
  });

  it("does not announce a failure for a paste superseded while its onPaste was in flight", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let reject: ((err: Error) => void) | null = null;
    const held = new Promise<void>((_resolve, rej) => {
      reject = rej;
    });
    let call = 0;
    const view = renderPasteGrid({
      state: cellSelection("r1", "name"),
      onPaste: () => (++call === 1 ? held : undefined),
    });

    firePaste(grid(), "first");
    await flushPasteAndAnnounce();
    firePaste(grid(), "second");
    await flushPasteAndAnnounce();
    expect(liveRegion(view)).toHaveTextContent("1 cell pasted");

    reject!(new Error("boom"));
    await flushPasteAndAnnounce();
    expect(liveRegion(view)?.textContent).toBe("1 cell pasted");
  });

  it("does not announce when no onPaste is wired up", async () => {
    const view = renderPasteGrid({ state: cellSelection("r1", "name") });

    firePaste(grid(), "x");
    await flushPasteAndAnnounce();

    expect(liveRegion(view)?.textContent).toBe("");
  });

  it("custom messages.pasteAnnouncement overrides the default text", async () => {
    const view = renderPasteGrid({
      state: cellSelection("r3", "qty"),
      onPaste: vi.fn(),
      messages: {
        pasteAnnouncement: ({ cellCount, rejectedCount, clipped }) =>
          `OVR ${cellCount}/${rejectedCount}/${clipped.rows}/${clipped.columns}`,
      },
    });

    firePaste(grid(), "1\t2\n3\t4\n5\t6");
    await flushPasteAndAnnounce();

    expect(liveRegion(view)).toHaveTextContent("OVR 1/0/2/1");
  });

  it("custom messages.pasteFailedAnnouncement overrides the failure text", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const view = renderPasteGrid({
      state: cellSelection("r1", "name"),
      onPaste: () => {
        throw new Error("boom");
      },
      messages: { pasteFailedAnnouncement: () => "NOPE" },
    });

    firePaste(grid(), "x");
    await flushPasteAndAnnounce();

    expect(liveRegion(view)).toHaveTextContent("NOPE");
  });
});

// The defect this suite's grouped case exists to pin. Grouping prepends a
// SYNTHETIC column the surface derives (`__pretable_group__`) — presentation,
// never editable. Excel knows nothing about it: it hands over exactly as many
// values as the user has real columns. While that column held a paste slot, a
// block anchored at the start of the row put its first value there — rejected
// as not-editable — and shifted every other value one column right, so pasting
// from a spreadsheet into a grouped grid LOST the user's first column.
describe("PretableSurface paste while grouped", () => {
  interface GroupedRow extends Record<string, unknown> {
    id: string;
    sector: string;
    name: string;
    note: string;
    qty: number;
  }

  const GROUPED_ROWS: GroupedRow[] = [
    { id: "r1", sector: "Tech", name: "Ada", note: "n1", qty: 1 },
    { id: "r2", sector: "Tech", name: "Linus", note: "n2", qty: 2 },
  ];

  // Grouping by `sector` hides it, so the drawn set is
  // [__pretable_group__, name, note, qty] — three real columns.
  const GROUPED_COLUMNS: PretableColumn<GroupedRow>[] = [
    { id: "sector", header: "Sector", type: "text" },
    { id: "name", header: "Name", editable: true },
    { id: "note", header: "Note", editable: true },
    { id: "qty", header: "Qty", type: "number", editable: true },
  ];

  async function renderGroupedPasteGrid(opts: {
    state: PretableSurfaceState;
    onPaste: (payload: PastePayload<GroupedRow>) => void;
  }) {
    const view = render(
      <PretableSurface<GroupedRow>
        ariaLabel="grouped-paste-grid"
        columns={GROUPED_COLUMNS}
        getRowId={(row) => row.id}
        initialExpansion={{ kind: "expanded" }}
        onPaste={opts.onPaste}
        onQueryChange={() => {}}
        overscan={0}
        query={{
          filters: [],
          sort: [],
          rowGroups: [{ columnId: "sector" }],
        }}
        rows={GROUPED_ROWS}
        state={opts.state}
        viewportHeight={300}
      />,
    );
    await expect
      .poll(
        () =>
          view.container.querySelectorAll("[data-pretable-group-row]").length,
      )
      .toBeGreaterThan(0);
    return view;
  }

  it("lands an Excel-shaped block one value per real column", async () => {
    const onPaste = vi.fn();
    // Focus on the group column of a data row: the leftmost cell of the row,
    // which is where Home lands and where a click on the tree column lands.
    const view = await renderGroupedPasteGrid({
      state: cellSelection("r1", GROUP_COLUMN_ID),
      onPaste,
    });

    // Three values for the three columns the user can actually write.
    firePaste(view.getByRole("treegrid"), "Ada2\tn9\t7");
    await flush();

    const payload = onPaste.mock.calls[0]![0] as PastePayload<GroupedRow>;
    expect(payload.cells.map((c) => [c.columnId, c.value])).toEqual([
      ["name", "Ada2"],
      ["note", "n9"],
      ["qty", 7],
    ]);
    // Nothing was aimed at a column nobody can write to.
    expect(payload.rejected).toEqual([]);
    expect(
      [...payload.cells, ...payload.rejected].map((c) => c.columnId),
    ).not.toContain(GROUP_COLUMN_ID);
    expect(payload.clipped).toEqual({ rows: 0, columns: 0 });
  });

  it("does not report a phantom clipped column for a whole-row selection", async () => {
    const onPaste = vi.fn();
    // Dragged from the tree cell to the last column: the whole row, as the
    // user sees it. One value tiles across every column of it.
    const view = await renderGroupedPasteGrid({
      state: rangeSelection("r1", "r1", GROUP_COLUMN_ID, "qty"),
      onPaste,
    });

    // A value every column accepts: `qty` is a number column, so a text value
    // would come back rejected and hide the geometry this test is about.
    firePaste(view.getByRole("treegrid"), "9");
    await flush();

    const payload = onPaste.mock.calls[0]![0] as PastePayload<GroupedRow>;
    expect(payload.cells.map((c) => c.columnId)).toEqual([
      "name",
      "note",
      "qty",
    ]);
    // The selection is three columns wide, not four. Measuring it against a
    // column space that still counts the synthetic one makes the target area
    // one wider than anything can be written to, and the paste reports —
    // and announces — a column "clipped to fit" that never existed.
    expect(payload.clipped).toEqual({ rows: 0, columns: 0 });
  });
});
