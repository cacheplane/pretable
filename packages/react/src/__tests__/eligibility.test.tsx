import "@testing-library/jest-dom/vitest";
import * as rowHeight from "../row-height";
import * as checkEngine from "../group-selection/engine";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import {
  createColumnHelper,
  createLocalRowModel,
  createModelHistory,
} from "@pretable/core";
import {
  Pretable,
  PretableSurface,
  type PretableSurfaceGrid,
  type PretableCheckedRowsChange,
} from "../public_api";

afterEach(cleanup);
const rows = [
  { id: 7, region: "West", status: "Pending" },
  { id: "7", region: "West", status: "Held" },
  { id: 8, region: "West", status: "Pending" },
  { id: 9, region: "East", status: "Pending" },
];
type Row = (typeof rows)[number];
const helper = createColumnHelper<Row>();
const columns = [
  helper.accessor("region", { type: "text" }),
  helper.accessor("status", { type: "text", editable: true }),
] as const;
const grant = {
  scope: "matching",
  coverage: "complete",
  owner: "orders",
  generation: 0,
} as const;
const config = {
  enabled: true,
  groupSelection: grant,
  eligibility: ({ row }: { row: Row }) =>
    row.status === "Held"
      ? ({ eligible: false, reason: "On hold" } as const)
      : true,
} as const;
type Grid = PretableSurfaceGrid<Row, Row["id"], typeof columns>;
let grid: Grid;
const props = {
  ariaLabel: "Orders",
  viewportHeight: 440,
  rowSelectionColumn: config,
  onGridReady: (g: Grid) => {
    grid = g;
  },
};
const flat = { ...props, rows, columns };
const ids = () => [...grid.checkedRows!.ids];
const boxes = () =>
  document.querySelectorAll<HTMLElement>("[data-pretable-row-select]");
const speech = () =>
  document.querySelector("[data-pretable-checks] [aria-live]");
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const selected = () => act(() => grid.exportCsv({ onlySelected: true }));
const copy = () =>
  fireEvent.keyDown(screen.getByRole("grid"), { key: "c", ctrlKey: true });
const filter = (value: string) =>
  ({
    filters: [{ columnId: "status", operator: "equals", value }],
    sort: [],
    rowGroups: [],
  }) as const;

test("eligible endpoints span only allowed leaves and blocked gestures preserve focus, ranges and anchor", () => {
  const changed = vi.fn();
  render(
    <PretableSurface
      {...flat}
      onCheckedRowsChange={changed}
      getBodyCellProps={() => ({ "aria-description": "Order status" })}
    />,
  );
  const cell = screen.getByRole("gridcell", { name: "Held" });
  fireEvent.click(cell);
  const { focus, selection } = grid.getState();
  fireEvent.click(boxes()[0]!);
  const blocked = boxes()[1]!;
  expect(blocked).toBeDisabled();
  expect(blocked).toHaveAccessibleDescription("On hold");
  expect(blocked).not.toHaveAttribute("aria-keyshortcuts");
  expect(cell).toHaveAccessibleDescription(/Order status.*On hold/);
  expect(fireEvent.keyDown(cell, { key: " ", shiftKey: true })).toBe(false);
  expect(speech()).toHaveTextContent("On hold");
  fireEvent.click(blocked, { shiftKey: true });
  fireEvent.click(
    screen.getByText("On hold", { selector: "[data-pretable-check-reason]" }),
  );
  expect(grid.getState().focus).toEqual(focus);
  expect(grid.getState().selection.ranges).toEqual(selection.ranges);
  fireEvent.click(boxes()[3]!, { shiftKey: true });
  expect(ids()).toEqual([7, 8, 9]);
  expect(changed).toHaveBeenCalledTimes(2);
});

test("facade adds, replacements, exclusions and selected output share eligibility with independent cell Copy", () => {
  const saveFile = vi.fn(),
    copyToClipboard = vi.fn(),
    changed = vi.fn();
  render(
    <PretableSurface
      {...flat}
      saveFile={saveFile}
      copyToClipboard={copyToClipboard}
      onCheckedRowsChange={changed}
    />,
  );
  act(() => grid.toggleRowSelection("7"));
  expect(ids()).toEqual([]);
  act(() => grid.selectRowRange(7, 9));
  expect(ids()).toEqual([7, 8, 9]);
  expect(grid.getSelectionSummary().state).toBe("all");
  act(() => grid.setRowSelection({ kind: "all", excludedRowIds: [8] }));
  expect(ids()).toEqual([7, 9]);
  selected();
  copy();
  expect(saveFile.mock.calls[0]![0].text).not.toContain("Held");
  expect(copyToClipboard.mock.calls[0]![0].text).not.toContain("Held");
  act(() => grid.selectAllVisibleRows());
  expect(ids()).toEqual([7, 8, 9]);
  act(() => grid.setRowSelection({ kind: "explicit", rowIds: ["7", 999] }));
  expect(ids()).toEqual([]);
  expect(changed).toHaveBeenCalledTimes(4);
  selected();
  copy();
  expect(saveFile).toHaveBeenCalledTimes(1);
  expect(copyToClipboard).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("gridcell", { name: "Held" }));
  copy();
  expect(copyToClipboard.mock.calls[1]![0].text).toContain("Held");
});

test("closed group counts and hidden checks survive filtering to blocked rows only", async () => {
  const model = createLocalRowModel({
    rows,
    columns,
    query: {
      ...filter("Pending"),
      filters: [],
      rowGroups: [{ columnId: "region" }],
    },
  });
  model.collapseAll();
  const saveFile = vi.fn(),
    copyToClipboard = vi.fn();
  render(
    <Pretable
      {...props}
      model={model}
      saveFile={saveFile}
      copyToClipboard={copyToClipboard}
    />,
  );
  const west = screen.getByRole("checkbox", { name: /in West$/ });
  fireEvent.click(west);
  expect(ids()).toEqual([7, 8]);
  expect(grid.checkedRows).toMatchObject({
    checked: 2,
    matching: 2,
    collapsed: 2,
    total: 4,
    eligible: 3,
  });
  expect(west.closest("[role=row]")).toHaveTextContent(
    /2 of 2 eligible.*1 unavailable/,
  );
  expect(speech()).toHaveTextContent(/West.*2 checked.*1 unavailable/);
  selected();
  await act(async () => {
    await model.setQuery(filter("Held")).finished;
  });
  await expect.poll(() => grid.checkedRows?.eligible).toBe(0);
  expect(grid.checkedRows).toMatchObject({ checked: 2, matching: 0, total: 1 });
  expect(button("Check all eligible")).toHaveAttribute("aria-disabled", "true");
  expect(screen.getByText(/No eligible rows/)).toBeVisible();
  selected();
  copy();
  expect(saveFile).not.toHaveBeenCalled();
  expect(copyToClipboard).not.toHaveBeenCalled();
  fireEvent.click(button("Clear checks"));
  expect(ids()).toEqual([]);
});

test("controlled holds prune once while stale and delayed echoes, release, null reset and grant changes cannot restore checks", async () => {
  const changes: PretableCheckedRowsChange<Row["id"]>[] = [];
  const setup = {
    ...flat,
    onCheckedRowsChange: (change: PretableCheckedRowsChange<Row["id"]>) =>
      changes.push(change),
  };
  const view = render(<Pretable {...setup} state={{ checkedRows: null }} />);
  act(() => grid.toggleAllMatching());
  expect(ids()).toEqual([]);
  const first = { checkedRows: changes[0]!.value };
  view.rerender(<Pretable {...setup} state={first} />);
  expect(ids()).toEqual([7, 8, 9]);
  const accepted = grid.checkedRows!;
  act(() => grid.toggleRowSelection(8));
  const held = rows.map((r) => (r.id === 7 ? { ...r, status: "Held" } : r));
  view.rerender(<Pretable {...setup} state={first} rows={held} />);
  await expect.poll(() => grid.checkedRows?.checked).toBe(2);
  expect(ids()).toEqual([8, 9]);
  expect(grid.checkedRows!.value).not.toBe(accepted.value);
  expect(grid.checkedRows!.revision).toBe(accepted.revision + 1);
  expect(speech()).toHaveTextContent(/1.*removed/);
  view.rerender(
    <Pretable {...setup} state={{ checkedRows: changes[1]!.value }} />,
  );
  await expect.poll(() => grid.checkedRows?.checked).toBe(2);
  expect(ids()).toEqual([8, 9]);
  expect(changes).toHaveLength(2);
  view.rerender(<Pretable {...setup} state={{ checkedRows: null }} />);
  expect(ids()).toEqual([]);
  act(() => grid.toggleAllMatching());
  view.rerender(
    <Pretable
      {...setup}
      state={{ checkedRows: changes[2]!.value }}
      rowSelectionColumn={{
        ...config,
        groupSelection: { ...grant, generation: 1 },
      }}
    />,
  );
  expect(ids()).toEqual([]);
});

test("rapid hidden model updates cannot resurrect a held check", async () => {
  const model = createLocalRowModel({ rows, columns, query: filter("Held") });
  const changed = vi.fn();
  render(
    <PretableSurface {...props} model={model} onCheckedRowsChange={changed} />,
  );
  act(() => grid.toggleRowSelection(7));
  act(() => grid.toggleRowSelection(8));
  expect(ids()).toEqual([7, 8]);
  act(() => {
    for (const status of ["Held", "Pending"])
      model.applyTransaction({ update: [{ id: 7, changes: { status } }] });
  });
  await expect.poll(() => grid.checkedRows?.checked).toBe(1);
  expect(ids()).toEqual([8]);
  expect(changed).toHaveBeenCalledTimes(2);
});

test.each([false, true])(
  "a burst of 17 saves preserves an untouched check and drops a transient hold (changed ID checked: %s)",
  async (checkChanged) => {
    const model = createLocalRowModel({ rows, columns });
    const changed = vi.fn();
    render(
      <PretableSurface
        {...props}
        model={model}
        onCheckedRowsChange={changed}
      />,
    );
    act(() => grid.toggleRowSelection(7));
    if (checkChanged) act(() => grid.toggleRowSelection(8));
    const accepted = grid.checkedRows!;
    act(() => {
      for (let i = 0; i < 17; i++) {
        model.applyTransaction({
          update: [
            {
              id: 8,
              changes: {
                region: "Region " + i,
                status: i === 0 ? "Held" : "Pending",
              },
            },
          ],
        });
      }
    });
    await expect
      .poll(() => grid.checkedRows?.reportRevision)
      .toBe(model.getState().snapshot.revision);
    expect(ids()).toEqual([7]);
    expect(grid.checkedRows?.eligible).toBe(3);
    expect(grid.checkedRows?.revision).toBe(
      accepted.revision + Number(checkChanged),
    );
    if (!checkChanged) expect(grid.checkedRows?.value).toBe(accepted.value);
    expect(changed).toHaveBeenCalledTimes(checkChanged ? 2 : 1);
  },
);

test("an invalid rule fails closed until explicit Retry and recovers empty", () => {
  let invalid = true;
  const eligibility = vi.fn(() => {
    if (invalid) throw Error("secret");
    return true;
  });
  const setup = { ...flat, rowSelectionColumn: { ...config, eligibility } };
  const view = render(<PretableSurface {...setup} />);
  expect(grid.checkedRows).toBeUndefined();
  expect(
    screen.getByText("Couldn’t check availability", { selector: "[dir=auto]" }),
  ).toBeVisible();
  expect(document.body).not.toHaveTextContent("secret");
  invalid = false;
  view.rerender(<PretableSurface {...setup} rows={rows.slice()} />);
  expect(eligibility).toHaveBeenCalledTimes(1);
  fireEvent.click(button("Retry"));
  expect(ids()).toEqual([]);
  expect(grid.checkedRows!.eligible).toBe(4);
});

test("checking requires a complete local matching grant", () => {
  expect(() =>
    render(
      <PretableSurface
        {...flat}
        rowSelectionColumn={
          { enabled: true, eligibility: config.eligibility } as never
        }
      />,
    ),
  ).toThrow(/groupSelection/);
  expect(() =>
    render(<PretableSurface {...flat} processing={{ filter: "external" }} />),
  ).toThrow(/complete/);
});

test("a batch draft leaves membership intact until Save and Undo never restores it", async () => {
  const model = createLocalRowModel({ rows, columns });
  const history = createModelHistory(model, {
    owner: "orders",
    policy: { generation: () => 1, authorize: () => true },
  });
  render(
    <PretableSurface
      {...props}
      model={model}
      history={history}
      batchEdit={{ ...grant, columnIds: ["status"], rowLabel: String }}
    />,
  );
  act(() => grid.toggleRowSelection(7));
  fireEvent.click(button("Batch edit"));
  await act(async () => {
    fireEvent.doubleClick(
      screen.getAllByRole("gridcell", { name: "Pending" })[0]!,
    );
  });
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "Held" } });
  await act(async () => {
    fireEvent.keyDown(input, { key: "Enter" });
  });
  expect(ids()).toEqual([7]);
  await act(async () => {
    fireEvent.click(button("Save 1 change"));
  });
  await act(async () => {
    fireEvent.click(button(/Undo/));
  });
  await expect.poll(() => grid.checkedRows?.eligible).toBe(3);
  expect(ids()).toEqual([]);
});

test("an ineligible anchor stays retired after release or disclosure, and blocked endpoints leave it unchanged", async () => {
  const model = createLocalRowModel({
    rows: rows.map((r) => ({ ...r, region: "West" })),
    columns,
    query: { filters: [], sort: [], rowGroups: [{ columnId: "region" }] },
  });
  model.expandAll();
  render(<PretableSurface {...props} model={model} />);
  fireEvent.click(boxes()[0]!);
  act(() => model.collapseAll());
  await expect.poll(() => grid.checkedRows?.collapsed).toBe(1);
  act(() => model.expandAll());
  await expect.poll(() => grid.checkedRows?.collapsed).toBe(0);
  fireEvent.click(boxes()[3]!, { shiftKey: true });
  expect(ids()).toEqual([7, 9]);
  act(() => grid.clearChecks());
  fireEvent.click(boxes()[0]!);
  act(() =>
    model.applyTransaction({
      update: [{ id: 7, changes: { status: "Held" } }],
    }),
  );
  await expect.poll(() => grid.checkedRows?.eligible).toBe(2);
  act(() =>
    model.applyTransaction({
      update: [{ id: 7, changes: { status: "Pending" } }],
    }),
  );
  await expect.poll(() => grid.checkedRows?.eligible).toBe(3);
  fireEvent.click(boxes()[3]!, { shiftKey: true });
  expect(ids()).toEqual([9]);
  act(() => grid.clearChecks());
  fireEvent.click(boxes()[0]!);
  act(() => {
    for (const status of ["Held", "Pending"])
      model.applyTransaction({ update: [{ id: 7, changes: { status } }] });
  });
  await expect.poll(() => grid.checkedRows?.checked).toBe(0);
  fireEvent.click(boxes()[3]!, { shiftKey: true });
  expect(ids()).toEqual([9]);
});

test("checked CSV and Copy revalidate after a saved hold during serialization", async () => {
  const model = createLocalRowModel({ rows, columns });
  const hold = () =>
    model.applyTransaction({
      update: [{ id: 7, changes: { status: "Held" } }],
    });
  const saveFile = vi.fn(),
    copyToClipboard = vi.fn();
  render(
    <PretableSurface
      {...props}
      model={model}
      saveFile={saveFile}
      copyToClipboard={copyToClipboard}
      onExport={() => {
        hold();
        return { text: "stale" } as never;
      }}
      onCopy={() => {
        hold();
        return { text: "stale" } as never;
      }}
    />,
  );
  act(() => grid.toggleRowSelection(7));
  selected();
  expect(saveFile).not.toHaveBeenCalled();
  await expect.poll(() => grid.checkedRows?.checked).toBe(0);
  act(() =>
    model.applyTransaction({
      update: [{ id: 7, changes: { status: "Pending" } }],
    }),
  );
  await expect.poll(() => grid.checkedRows?.eligible).toBe(3);
  act(() => grid.toggleRowSelection(7));
  copy();
  expect(copyToClipboard).not.toHaveBeenCalled();
  await expect.poll(() => grid.checkedRows?.checked).toBe(0);
});

test("initial evaluation and superseded replacements withhold checks, Cancel returns focus and rotation retires work", async () => {
  const many = Array.from({ length: 10002 }, (_, id) => ({ ...rows[0]!, id }));
  const changed = vi.fn(),
    saveFile = vi.fn(),
    copyToClipboard = vi.fn();
  const setup = {
    ...flat,
    rows: many,
    onCheckedRowsChange: changed,
    saveFile,
    copyToClipboard,
  };
  const view = render(<PretableSurface {...setup} />);
  expect(grid.checkedRows).toBeUndefined();
  await expect.poll(() => grid.checkedRows?.eligible).toBe(many.length);
  act(() => grid.toggleRowSelection(7));
  const original = button("Check all eligible");
  original.focus();
  fireEvent.click(original);
  expect(grid.checkedRows?.busy).toBe(true);
  const cancel = button("Cancel");
  cancel.focus();
  fireEvent.click(cancel);
  expect(original).toHaveFocus();
  expect(ids()).toEqual([7]);
  const held = many.map((row) => ({ ...row, status: "Held" }));
  view.rerender(<PretableSurface {...setup} rows={held} />);
  expect(grid.checkedRows).toBeUndefined();
  selected();
  copy();
  expect(saveFile).not.toHaveBeenCalled();
  expect(copyToClipboard).not.toHaveBeenCalled();
  view.rerender(<PretableSurface {...setup} />);
  await expect.poll(() => grid.checkedRows?.eligible).toBe(many.length);
  expect(ids()).toEqual([]);
  act(() => grid.toggleAllMatching());
  const stale = grid;
  view.rerender(
    <PretableSurface
      {...setup}
      rowSelectionColumn={{
        ...config,
        groupSelection: { ...grant, generation: 2 },
      }}
    />,
  );
  expect(stale.checkedRows).toBeUndefined();
  act(() => stale.exportCsv({ onlySelected: true }));
  expect(saveFile).not.toHaveBeenCalled();
  await expect.poll(() => grid.checkedRows?.checked).toBe(0);
  expect(changed).toHaveBeenCalledTimes(1);
});

test("a drawn reason failure cannot leak policy details and Retry stays empty", () => {
  let attempts = 0;
  const eligibility = ({ rowId }: { rowId: Row["id"] }) => {
    if (rowId !== "7") return true;
    if (++attempts === 2) throw new Error("secret");
    return false;
  };
  render(
    <PretableSurface
      {...flat}
      rowSelectionColumn={{ ...config, eligibility }}
    />,
  );
  expect(grid.checkedRows).toBeUndefined();
  expect(document.body).not.toHaveTextContent("secret");
  fireEvent.click(button("Retry"));
  expect(ids()).toEqual([]);
  expect(boxes()[1]).toHaveAccessibleDescription("Unavailable");
});

test("inline policy renders keep checks, toggling the rule or losing coverage retires them", async () => {
  const view = render(<PretableSurface {...flat} />);
  act(() => grid.toggleRowSelection(7));
  view.rerender(
    <PretableSurface
      {...flat}
      rowSelectionColumn={{
        ...config,
        eligibility: ({ row, rowId }) =>
          config.eligibility({ row }) && rowId !== "7",
      }}
    />,
  );
  expect(ids()).toEqual([7]);
  view.rerender(
    <PretableSurface
      {...flat}
      rowSelectionColumn={{ enabled: true, groupSelection: grant }}
    />,
  );
  expect(ids()).toEqual([]);
  expect(grid.checkedRows?.eligible).toBe(rows.length);
  act(() => grid.toggleAllMatching());
  view.rerender(<PretableSurface {...flat} />);
  expect(ids()).toEqual([]);
  act(() => grid.toggleAllMatching());
  view.rerender(
    <PretableSurface {...flat} processing={{ filter: "external" }} />,
  );
  expect(grid.checkedRows).toBeUndefined();
  view.rerender(<PretableSurface {...flat} />);
  await expect.poll(() => grid.checkedRows?.checked).toBe(0);
});

test("a localized status reports eligible counts, fallback text and unavailable totals without header controls", () => {
  render(
    <div dir="rtl">
      <PretableSurface
        {...flat}
        rowSelectionColumn={{
          ...config,
          headerCheckbox: false,
          eligibility: ({ row }) => row.status !== "Held",
        }}
        messages={{
          eligibilityLabel: ({ part, defaultLabel, unavailable }) =>
            part === "reason"
              ? "En attente"
              : part === "unavailable"
                ? unavailable + " indisponible"
                : defaultLabel,
        }}
      />
    </div>,
  );
  expect(boxes()[1]).toHaveAccessibleDescription("En attente");
  expect(
    document.querySelector("[data-pretable-checks-status]"),
  ).toHaveTextContent(/0 of 3 eligible.*1 indisponible/);
  expect(
    screen.queryByRole("button", { name: "Check all eligible" }),
  ).toBeNull();
  expect(document.querySelector("[data-pretable-row-select-all]")).toBeNull();
  expect(button("Clear checks")).toBeVisible();
});

test("a host description by ID stays associated with the saved denial reason", () => {
  render(
    <>
      <span id="order-hint">Order status</span>
      <PretableSurface
        {...flat}
        getBodyCellProps={() => ({ "aria-describedby": "order-hint" })}
      />
    </>,
  );
  const cell = screen.getByRole("gridcell", { name: "Held" });
  fireEvent.click(cell);
  expect(cell).toHaveAccessibleDescription(/Order status.*On hold/);
});

test("blank localized reason text cannot enable an unavailable record", () => {
  render(
    <PretableSurface
      {...flat}
      rowSelectionColumn={{ ...config, eligibility: () => false }}
      messages={{
        eligibilityLabel: ({ part, defaultLabel }) =>
          part === "reason" ? "" : defaultLabel,
      }}
    />,
  );
  expect(boxes()[0]).toBeDisabled();
  expect(boxes()[0]).not.toHaveAttribute("aria-keyshortcuts");
  expect(boxes()[0]).toHaveAccessibleDescription("Unavailable");
});

test("the measurement cache forgets virtualized reasons and revocation removes the current reason", async () => {
  const many = Array.from({ length: 100 }, (_, id) => ({ ...rows[0]!, id }));
  const setup = {
    ...flat,
    rows: many,
    overscan: 0,
    rowSelectionColumn: {
      ...config,
      eligibility: ({ rowId }: { rowId: Row["id"] }) =>
        ({ eligible: false, reason: "Hold " + rowId }) as const,
    },
  };
  const view = render(<PretableSurface {...setup} />);
  const viewport = screen.getByRole("grid");
  expect(screen.getByText("Hold 0")).toBeVisible();
  fireEvent.scroll(viewport, { target: { scrollTop: 1800 } });
  await expect.poll(() => screen.queryByText("Hold 0")).toBeNull();
  const measure = vi.spyOn(rowHeight, "measureRenderedRowHeight");
  try {
    fireEvent.scroll(viewport, { target: { scrollTop: 0 } });
    const visible = await screen.findByText("Hold 0");
    expect(measure.mock.calls.some(([node]) => node.contains(visible))).toBe(
      true,
    );
    view.rerender(
      <PretableSurface
        {...setup}
        rowSelectionColumn={{ enabled: true, groupSelection: grant }}
      />,
    );
    expect(screen.queryByText("Hold 0")).toBeNull();
  } finally {
    measure.mockRestore();
  }
});

test("a programmatic span ending at a blocked ID cannot seed a Shift span", () => {
  render(<PretableSurface {...flat} />);
  act(() => grid.selectRowRange(7, "7"));
  expect(ids()).toEqual([7]);
  fireEvent.click(boxes()[3]!, { shiftKey: true });
  expect(ids()).toEqual([7, 9]);
});

test("an unrelated save preserves a visible unchecked Shift anchor", async () => {
  const model = createLocalRowModel({ rows, columns });
  render(<PretableSurface {...props} model={model} />);
  fireEvent.click(boxes()[0]!);
  fireEvent.click(boxes()[0]!);
  expect(ids()).toEqual([]);
  act(() =>
    model.applyTransaction({
      update: [{ id: 9, changes: { region: "West" } }],
    }),
  );
  await expect.poll(() => grid.checkedRows?.eligible).toBe(3);
  fireEvent.click(boxes()[3]!, { shiftKey: true });
  expect(ids()).toEqual([7, 8, 9]);
});

test("an eligibility announcement uses only the affected branch's checks", () => {
  const model = createLocalRowModel({
    rows,
    columns,
    query: { filters: [], sort: [], rowGroups: [{ columnId: "region" }] },
  });
  model.collapseAll();
  const settled = vi.fn();
  render(
    <PretableSurface
      {...props}
      model={model}
      messages={{
        eligibilityLabel: (args) => {
          if (args.part === "settled") settled(args);
          return args.defaultLabel;
        },
      }}
    />,
  );
  fireEvent.click(screen.getByRole("checkbox", { name: /in East$/ }));
  fireEvent.click(screen.getByRole("checkbox", { name: /in West$/ }));
  expect(grid.checkedRows?.checked).toBe(3);
  expect(speech()).toHaveTextContent(/West.*2 checked.*1 unavailable/);
  expect(settled).toHaveBeenLastCalledWith(
    expect.objectContaining({
      name: "West",
      total: 3,
      eligible: 2,
      matching: 2,
      checked: 2,
    }),
  );
});

test.each(["hold", "rotation", "unmount", "current", "cell"] as const)(
  "deferred clipboard fallback rechecks selected permission after %s",
  async (mode) => {
    const model = createLocalRowModel({ rows, columns });
    const setup = {
      ...props,
      model,
      onCopy: () => ({ text: "copy", html: "<b>copy</b>" }),
    };
    const view = render(<PretableSurface {...setup} />);
    if (mode === "cell")
      fireEvent.click(screen.getByRole("gridcell", { name: "Held" }));
    else act(() => grid.toggleRowSelection(7));
    let reject!: () => void;
    const write = vi.fn(
      () =>
        new Promise<void>((_, fail) => {
          reject = () => fail(new Error("unsupported"));
        }),
    );
    const writeText = vi.fn();
    const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { write, writeText },
    });
    vi.stubGlobal("ClipboardItem", class {});
    try {
      copy();
      expect(write).toHaveBeenCalledTimes(1);
      if (mode === "hold" || mode === "cell")
        act(() =>
          model.applyTransaction({
            update: [{ id: 7, changes: { status: "Held" } }],
          }),
        );
      if (mode === "rotation")
        view.rerender(
          <PretableSurface
            {...setup}
            rowSelectionColumn={{
              ...config,
              groupSelection: { ...grant, generation: 1 },
            }}
          />,
        );
      if (mode === "unmount") view.unmount();
      await act(async () => {
        reject();
      });
      if (mode === "current" || mode === "cell")
        expect(writeText).toHaveBeenCalledWith("copy");
      else expect(writeText).not.toHaveBeenCalled();
    } finally {
      if (original) Object.defineProperty(navigator, "clipboard", original);
      else Reflect.deleteProperty(navigator, "clipboard");
      vi.unstubAllGlobals();
    }
  },
);

test("an unpinned tree can scroll away without losing reasons or their accessible descriptions", async () => {
  const wide = [columns[0], { ...columns[1], widthPx: 800 }] as const;
  const model = createLocalRowModel({
    rows,
    columns: wide,
    query: { filters: [], sort: [], rowGroups: [{ columnId: "region" }] },
  });
  model.expandAll();
  render(
    <>
      <span id="host-hint">Status</span>
      <PretableSurface
        {...props}
        model={model}
        onGridReady={undefined}
        overscan={0}
        getBodyCellProps={() => ({ "aria-describedby": "host-hint" })}
      />
    </>,
  );
  const viewport = screen.getByRole("treegrid");
  Object.defineProperty(viewport, "clientWidth", {
    configurable: true,
    value: 320,
  });
  fireEvent.scroll(viewport, { target: { scrollLeft: 0 } });
  const selectionWidth = () =>
    document.querySelector<HTMLElement>("[data-pretable-row-select-header]")!
      .style.width;
  const initial = selectionWidth();
  expect(
    screen.getByText("On hold").closest("[data-pretable-group-leaf]"),
  ).not.toBeNull();
  fireEvent.scroll(viewport, { target: { scrollLeft: 490 } });
  await expect
    .poll(() => document.querySelector("[data-pretable-group-leaf]"))
    .toBeNull();
  const cell = screen.getByRole("gridcell", { name: "Held" });
  expect(cell).toHaveAccessibleDescription(/Status.*On hold/);
  expect(
    screen.getByText("On hold").closest("[data-pretable-row-select-cell]"),
  ).not.toBeNull();
  expect(selectionWidth()).toBe(initial);
  expect(parseFloat(initial)).toBeGreaterThanOrEqual(84);
});

test("a failed unrestricted recount preserves the accepted set for a subsequent report", async () => {
  const model = createLocalRowModel({ rows, columns });
  render(
    <PretableSurface
      {...props}
      model={model}
      rowSelectionColumn={{ enabled: true, groupSelection: grant }}
    />,
  );
  act(() => grid.toggleRowSelection(7));
  const accepted = grid.checkedRows!;
  const prepare = vi
    .spyOn(checkEngine, "prepareChecks")
    .mockImplementationOnce((base, action) =>
      checkEngine.CheckedRows.prepare(base, action, { storageBytes: 1 }),
    );
  try {
    act(() =>
      model.applyTransaction({
        update: [{ id: 9, changes: { region: "West" } }],
      }),
    );
    await expect.poll(() => grid.checkedRows).toBeUndefined();
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(
      document.querySelector("[data-pretable-checks-status]"),
    ).toHaveTextContent(/Narrow the filter/);
    await act(async () => {
      await model.setQuery(filter("Pending")).finished;
    });
    await expect.poll(() => grid.checkedRows?.checked).toBe(1);
    expect(grid.checkedRows?.value).toBe(accepted.value);
    expect(ids()).toEqual([7]);
  } finally {
    prepare.mockRestore();
  }
});
