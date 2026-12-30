import "@testing-library/jest-dom/vitest";
import { useState } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import {
  createColumnHelper,
  createLocalRowModel,
  type PretablePivotScopeSnapshot,
} from "@pretable/core";
import {
  Pretable,
  PretableSurface,
  type PretableSurfaceGrid,
  type PretableCheckedRowsChange,
  type PretableCheckedRowsValue,
} from "../public_api";

afterEach(cleanup);
const rows = [
  { id: 7, region: "West", city: "Seattle", status: "Pending" },
  { id: "7", region: "West", city: "Seattle", status: "Fulfilled" },
  { id: 8, region: "West", city: "Portland", status: "Pending" },
  { id: 9, region: "East", city: "Boston", status: "Pending" },
];
type Order = (typeof rows)[number];
const helper = createColumnHelper<Order>();
const columns = [
  helper.accessor("region", { type: "text", header: "Region" }),
  helper.accessor("city", { type: "text", header: "City" }),
  helper.accessor("status", { type: "text", header: "Status" }),
] as const;
const query = {
  rowGroups: [{ columnId: "region" }, { columnId: "city" }],
  filters: [{ columnId: "status", operator: "equals", value: "Pending" }],
  sort: [],
} as const;
const grant = {
  scope: "matching",
  coverage: "complete",
  owner: "orders",
  generation: 0,
} as const;
const rowSelectionColumn = { enabled: true, groupSelection: grant } as const;
type Grid = PretableSurfaceGrid<Order, Order["id"], typeof columns>;
let handle: Grid;
const props = {
  ariaLabel: "Orders",
  rowSelectionColumn,
  viewportHeight: 540,
  onGridReady: (grid: Grid) => {
    handle = grid;
  },
};
const flat = { ...props, columns, rows };
const button = (name: string) => screen.getByRole("button", { name });
const group = (path: string) =>
  screen.getByRole("checkbox", {
    name: new RegExp("matching rows in " + path + "$", "i"),
  });
const checks = () => handle.checkedRows!;
const ids = () => [...checks().ids];
const ctrl = (key: string) =>
  fireEvent.keyDown(screen.getByRole("grid"), { key, ctrlKey: true });
const selected = () => act(() => handle.exportCsv({ onlySelected: true }));
const leaves = () => [
  ...document.querySelectorAll<HTMLElement>("[data-pretable-row-select]"),
];
const local = () => createLocalRowModel({ rows, columns, query });
test("closed group, nested exceptions, filter changes and hidden counts use matching leaves", async () => {
  const model = local();
  model.collapseAll();
  const onCheckedRowsChange = vi.fn();
  render(
    <Pretable
      {...props}
      model={model}
      onCheckedRowsChange={onCheckedRowsChange}
    />,
  );
  const notify = vi.fn();
  const stop = handle.subscribe(notify);
  fireEvent.click(group("West"));
  expect(ids()).toEqual([7, 8]);
  expect(notify).toHaveBeenCalledTimes(1);
  expect(checks()).toMatchObject({
    checked: 2,
    matching: 2,
    collapsed: 2,
    total: 3,
  });
  expect(button("Expand West")).toBeInTheDocument();
  expect(screen.getByText("2 of 2")).toBeInTheDocument();
  expect(
    document.querySelector("[data-pretable-row-select-all]"),
  ).toHaveAttribute("aria-checked", "mixed");
  act(() => model.expandAll());
  expect(checks().collapsed).toBe(0);
  fireEvent.click(group("West, Seattle"));
  expect(ids()).toEqual([8]);
  expect(group("West")).toHaveAttribute("aria-checked", "mixed");
  await act(async () => {
    await model.setQuery({ ...query, filters: [] }).finished;
  });
  await expect.poll(() => checks().busy).toBe(false);
  expect(screen.getByText("1 of 3")).toBeInTheDocument();
  expect(onCheckedRowsChange).toHaveBeenCalledTimes(2);
  fireEvent.click(group("West"));
  expect(ids()).toEqual([7, "7", 8]);
  fireEvent.click(group("West"));
  expect(ids()).toEqual([]);
  stop();
});

test("cell selection stays independent and Shift-click adds a displayed span", () => {
  const changed = vi.fn();
  const activate = vi.fn();
  render(
    <PretableSurface
      {...flat}
      onCheckedRowsChange={changed}
      onRowActivate={activate}
    />,
  );
  fireEvent.click(leaves()[0]!);
  fireEvent.click(leaves()[2]!, { shiftKey: true });
  expect(ids()).toEqual([7, "7", 8]);
  fireEvent.click(leaves()[1]!);
  ctrl("a");
  expect(handle.getState().selection.ranges).toHaveLength(1);
  expect(ids()).toEqual([7, 8]);
  expect(leaves()[1]).toHaveAttribute("aria-checked", "false");
  expect(activate).not.toHaveBeenCalled();
  expect(changed).toHaveBeenCalledTimes(3);
  fireEvent.click(button("Clear checks"));
  expect(ids()).toEqual([]);
  expect(handle.getState().selection.ranges).toHaveLength(1);
  fireEvent.click(button("Check all matching"));
  fireEvent.keyDown(screen.getByRole("grid"), { key: "Escape" });
  expect(ids()).toEqual([]);
  expect(handle.getState().selection.ranges).toHaveLength(0);
});

test("Shift+Space toggles the focused group without disclosure, ignores modifiers, inner buttons and IME", () => {
  const model = local();
  model.collapseAll();
  render(<PretableSurface {...props} model={model} />);
  const row = group("West").closest("[role=row]")!;
  const cell = within(row as HTMLElement)
    .getAllByRole("gridcell")
    .at(-1)!;
  fireEvent.click(cell);
  const shift = { key: " ", shiftKey: true };
  fireEvent.keyDown(cell, { ...shift, isComposing: true });
  fireEvent.keyDown(cell, { ...shift, ctrlKey: true });
  fireEvent.keyDown(button("Expand West"), shift);
  expect(ids()).toEqual([]);
  fireEvent.keyDown(cell, shift);
  expect(ids()).toEqual([7, 8]);
  expect(cell).toHaveAccessibleDescription(/2 of 2.*Shift\+Space/);
  fireEvent.keyDown(cell, { key: " " });
  expect(button("Collapse West")).toBeInTheDocument();
});

test("controlled refusal, delayed echo, supersession and stale grants", () => {
  const changes: PretableCheckedRowsChange<Order["id"]>[] = [];
  const controlled = {
    ...flat,
    onCheckedRowsChange: (change: PretableCheckedRowsChange<Order["id"]>) =>
      changes.push(change),
  };
  const view = render(
    <PretableSurface {...controlled} state={{ checkedRows: null }} />,
  );
  act(() => handle.toggleRowSelection(7));
  expect(ids()).toEqual([]);
  act(() => handle.toggleRowSelection(9));
  expect(changes).toHaveLength(2);
  const echo = (i: number) => ({ checkedRows: changes[i]!.value });
  view.rerender(<PretableSurface {...controlled} state={echo(0)} />);
  expect(ids()).toEqual([]);
  view.rerender(<PretableSurface {...controlled} state={echo(1)} />);
  expect(ids()).toEqual([9]);
  expect(changes).toHaveLength(2);
  act(() => handle.toggleAllMatching());
  view.rerender(
    <PretableSurface {...controlled} rows={rows.slice(1)} state={echo(1)} />,
  );
  view.rerender(
    <PretableSurface {...controlled} rows={rows.slice(1)} state={echo(2)} />,
  );
  expect(ids()).toEqual([9]);
  view.rerender(
    <PretableSurface
      {...controlled}
      rowSelectionColumn={{
        enabled: true,
        groupSelection: { ...grant, generation: 1 },
      }}
      state={echo(1)}
    />,
  );
  expect(ids()).toEqual([]);
});

test("explicit and symbolic requests are captured once and model replacement retires old handles", () => {
  const model = createLocalRowModel({ rows, columns });
  const view = render(<PretableSurface {...props} model={model} />);
  act(() => handle.setRowSelection({ kind: "all", excludedRowIds: ["7"] }));
  const rowsSlice = handle.getState().selection.rows;
  expect(rowsSlice.kind === "explicit" && rowsSlice.rowIds).toBe(checks().ids);
  expect(ids()).toEqual([7, 8, 9]);
  act(() => model.applyTransaction({ remove: [7] }));
  act(() => model.applyTransaction({ add: [rows[0]!] }));
  expect(ids()).toEqual([8, 9]);
  act(() =>
    handle.setRowSelection({
      kind: "explicit",
      rowIds: [7],
      ranges: [{ startRowId: "7", endRowId: 9 }],
      excludedRowIds: [8],
    }),
  );
  expect(new Set(ids())).toEqual(new Set([7, "7", 9]));
  const old = handle;
  view.rerender(
    <PretableSurface
      {...props}
      model={createLocalRowModel({ rows, columns })}
    />,
  );
  expect(ids()).toEqual([]);
  act(() => old.toggleRowSelection(9));
  expect(ids()).toEqual([]);
});

test("invalid grants, conflicting controls and duplicate identities fail at configuration", () => {
  expect(() =>
    render(
      <PretableSurface
        {...flat}
        rowSelectionColumn={{
          enabled: true,
          groupSelection: { ...grant, owner: " " },
        }}
      />,
    ),
  ).toThrow(/owner/);
  expect(() =>
    render(<PretableSurface {...flat} onRowSelectionChange={() => {}} />),
  ).toThrow(/onRowSelectionChange/);
  expect(() =>
    render(<PretableSurface {...flat} rows={[rows[0]!, rows[0]!]} />),
  ).toThrow(/Duplicate row ID/);
});

test("hiding header still permits clearing and external processing suppresses matching checks", () => {
  const view = render(
    <PretableSurface
      {...flat}
      rowSelectionColumn={{ ...rowSelectionColumn, headerCheckbox: false }}
    />,
  );
  expect(
    screen.queryByRole("button", { name: "Check all matching" }),
  ).toBeNull();
  expect(document.querySelector("[data-pretable-row-select-all]")).toBeNull();
  fireEvent.click(leaves()[0]!);
  fireEvent.click(button("Clear checks"));
  view.rerender(
    <PretableSurface {...flat} processing={{ filter: "external" }} />,
  );
  expect(handle.checkedRows).toBeUndefined();
  expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
});

test("pivot transition retires checks", () => {
  const snapshot: PretablePivotScopeSnapshot = {
    sourceId: "orders",
    generation: 1,
    coverage: "complete",
    canInspect: true,
    pivotFields: ["region", "city"],
    detailFields: ["status"],
  };
  const scope = { getSnapshot: () => snapshot, subscribe: () => () => {} };
  render(<PretableSurface {...flat} pivot={{ scope }} />);
  act(() => handle.toggleAllMatching());
  fireEvent.click(button("Pivot"));
  expect(handle.checkedRows).toBeUndefined();
  fireEvent.click(button("Table"));
  expect(ids()).toEqual([]);
});

test("option off keeps checkbox Select All behavior", () => {
  render(<PretableSurface {...flat} rowSelectionColumn={{ enabled: true }} />);
  ctrl("a");
  expect(handle.checkedRows).toBeUndefined();
  expect(handle.getState().selection.rows.kind).toBe("all");
});

test("empty and hidden selected output refused before serialization, fresh request in report order", async () => {
  const model = local();
  model.collapseAll();
  const saveFile = vi.fn(),
    copyToClipboard = vi.fn();
  render(
    <PretableSurface
      {...props}
      model={model}
      saveFile={saveFile}
      copyToClipboard={copyToClipboard}
    />,
  );
  selected();
  expect(saveFile).not.toHaveBeenCalled();
  act(() => handle.setRowSelection({ kind: "explicit", rowIds: [7, "7", 8] }));
  selected();
  expect(saveFile).not.toHaveBeenCalled();
  expect(
    screen.getByText(/1 filtered out.*2 in closed groups.*expand/i, {
      selector: "[data-pretable-checks-detail]",
    }),
  ).toBeInTheDocument();
  act(() => model.expandAll());
  fireEvent.keyDown(screen.getByRole("treegrid"), { key: "c", ctrlKey: true });
  expect(copyToClipboard).not.toHaveBeenCalled();
  await act(async () => {
    await model.setQuery({ ...query, filters: [], rowGroups: [] }).finished;
  });
  // The model commit may precede the surface's checked-count reconciliation.
  await expect
    .poll(() => handle.checkedRows)
    .toMatchObject({
      busy: false,
      matching: 3,
      collapsed: 0,
    });
  selected();
  ctrl("c");
  expect(saveFile.mock.calls[0]![0].text).toContain("Fulfilled");
  expect(saveFile.mock.calls[0]![0].text).not.toContain("Boston");
  expect(copyToClipboard.mock.calls[0]![0].text).toMatch(
    /Seattle[\s\S]*Portland/,
  );
});

test("selected delivery rechecks after host serialization and cell copy has precedence", () => {
  const saveFile = vi.fn(),
    copyToClipboard = vi.fn();
  render(
    <PretableSurface
      {...flat}
      saveFile={saveFile}
      copyToClipboard={copyToClipboard}
      onExport={() => {
        handle.clearChecks();
        return { text: "retired" } as never;
      }}
    />,
  );
  act(() => handle.toggleRowSelection(7));
  selected();
  expect(saveFile).not.toHaveBeenCalled();
  act(() => handle.toggleRowSelection(7));
  ctrl("a");
  ctrl("c");
  expect(copyToClipboard.mock.calls[0]![0].text).toContain("Boston");
});

test("long work can be cancelled and cannot publish across an owner change", async () => {
  const many = Array.from({ length: 20000 }, (_, id) => ({ ...rows[0]!, id }));
  const changed = vi.fn();
  const large = { ...flat, rows: many, onCheckedRowsChange: changed };
  const view = render(<PretableSurface {...large} />);
  const original = button("Check all matching");
  original.focus();
  fireEvent.click(original);
  expect(checks().busy).toBe(true);
  button("Cancel").focus();
  fireEvent.click(button("Cancel"));
  expect(original).toHaveFocus();
  expect(ids()).toEqual([]);
  fireEvent.click(button("Check all matching"));
  fireEvent.keyDown(screen.getByRole("grid"), { key: "Escape" });
  expect(checks().busy).toBe(false);
  fireEvent.click(button("Check all matching"));
  view.rerender(
    <PretableSurface
      {...large}
      rowSelectionColumn={{
        enabled: true,
        groupSelection: { ...grant, owner: "other" },
      }}
    />,
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  expect(changed).not.toHaveBeenCalled();
  expect(ids()).toEqual([]);
});

test("changing modes retires the legacy selection and ignores old handles", () => {
  const oldProps = { ...flat, rowSelectionColumn: { enabled: true } as const };
  const view = render(<PretableSurface {...oldProps} />);
  const old = handle;
  act(() => old.toggleRowSelection(9));
  view.rerender(<PretableSurface {...flat} />);
  expect(ids()).toEqual([]);
  expect(
    leaves().every((el) => el.getAttribute("aria-checked") === "false"),
  ).toBe(true);
  act(() => old.toggleRowSelection(8));
  view.rerender(<PretableSurface {...oldProps} />);
  expect(handle.isRowSelected(8)).toBe(false);
  expect(handle.isRowSelected(9)).toBe(false);
});

test("zero results retain filtered checks and only Clear checks can remove them", async () => {
  const model = local();
  render(<PretableSurface {...props} toolPanel={false} model={model} />);
  act(() => handle.toggleAllMatching());
  await act(async () => {
    await model.setQuery({
      ...query,
      filters: [{ columnId: "status", operator: "equals", value: "Unknown" }],
    }).finished;
  });
  await expect.poll(() => checks().busy).toBe(false);
  expect(ids()).toEqual([7, 8, 9]);
  expect(checks().matching).toBe(0);
  expect(
    document.querySelector("[data-pretable-row-select-all]"),
  ).toBeDisabled();
  fireEvent.click(button("Clear checks"));
  expect(ids()).toEqual([]);
});

test("dirty Quick Filter blocks gestures and its committed result preserves exceptions", async () => {
  render(
    <PretableSurface
      {...flat}
      quickFilter={{
        coverage: "complete",
        generation: 0,
        columns: [{ id: "status", source: "display" }],
      }}
    />,
  );
  const input = screen.getByRole("textbox", {
    name: /Quick filter in Orders/i,
  });
  act(() => handle.toggleRowSelection("7"));
  fireEvent.change(input, { target: { value: "Pending" } });
  act(() => handle.toggleAllMatching());
  expect(ids()).toEqual(["7"]);
  fireEvent.keyDown(input, { key: "Enter" });
  await screen.findByText("3 of 4 rows", {
    selector: "[data-pretable-quick-filter-count]",
  });
  await expect.poll(() => checks().busy).toBe(false);
  expect(ids()).toEqual(["7"]);
  expect(checks().matching).toBe(0);
  fireEvent.click(button("Check all matching"));
  expect(ids()).toEqual([7, "7", 8, 9]);
  fireEvent.click(button("Uncheck all matching"));
  expect(ids()).toEqual(["7"]);
});

test("controlled proposal cannot arrive in the same commit as a data replacement", () => {
  const change = vi.fn();
  const view = render(
    <PretableSurface
      {...flat}
      state={{ checkedRows: null }}
      onCheckedRowsChange={change}
    />,
  );
  act(() => handle.toggleAllMatching());
  view.rerender(
    <PretableSurface
      {...flat}
      rows={rows.slice(1)}
      state={{ checkedRows: change.mock.calls[0]![0].value }}
      onCheckedRowsChange={change}
    />,
  );
  expect(ids()).toEqual([]);
});

test("rows updates preserve unchanged identities and leave replacements unchecked", () => {
  const view = render(<PretableSurface {...flat} />);
  act(() => handle.toggleAllMatching());
  view.rerender(<PretableSurface {...flat} rows={rows.slice(1)} />);
  expect(ids()).toEqual(["7", 8, 9]);
  view.rerender(
    <PretableSurface
      {...flat}
      rows={rows.map((r) => ({ ...r, region: "East" }))}
    />,
  );
  expect(new Set(ids())).toEqual(new Set(["7", 8, 9]));
});

test("Shift+Space on a leaf preserves cells and focus. Plain Space still activates the row", () => {
  const onRowActivate = vi.fn();
  render(<PretableSurface {...flat} onRowActivate={onRowActivate} />);
  const cell = screen.getAllByRole("gridcell", { name: "Seattle" })[0]!;
  fireEvent.click(cell);
  const ranges = handle.getState().selection.ranges;
  const focus = handle.getState().focus;
  onRowActivate.mockClear();
  fireEvent.keyDown(cell, { shiftKey: true, key: " " });
  expect(ids()).toEqual([7]);
  expect(handle.getState().selection.ranges).toEqual(ranges);
  expect(handle.getState().focus).toEqual(focus);
  expect(onRowActivate).not.toHaveBeenCalled();
  fireEvent.keyDown(cell, { key: " " });
  expect(ids()).toEqual([7]);
  expect(onRowActivate).toHaveBeenCalledTimes(1);
});

test("reentrant access loss suppresses clipboard delivery and stale handle reads", () => {
  const model = createLocalRowModel({ rows, columns });
  const copyToClipboard = vi.fn();
  render(
    <PretableSurface
      {...props}
      model={model}
      copyToClipboard={copyToClipboard}
      onCopy={() => {
        model.applyTransaction({ remove: [7] });
        expect(handle.checkedRows).toBeUndefined();
        return { text: "retired" } as never;
      }}
    />,
  );
  act(() => handle.toggleRowSelection(7));
  ctrl("c");
  expect(copyToClipboard).not.toHaveBeenCalled();
  expect(ids()).toEqual([]);
});

test("a group can expand during preparation without changing captured membership", async () => {
  const many = Array.from({ length: 10002 }, (_, id) => ({ ...rows[0]!, id }));
  const model = createLocalRowModel({ rows: many, columns, query });
  model.collapseAll();
  const onCheckedRowsChange = vi.fn();
  render(
    <PretableSurface
      {...props}
      model={model}
      onCheckedRowsChange={onCheckedRowsChange}
    />,
  );
  fireEvent.click(group("West"));
  expect(checks().busy).toBe(true);
  act(() => model.expandAll());
  await expect.poll(() => checks().busy).toBe(false);
  expect(checks().checked).toBe(many.length);
  expect(
    document.querySelector("[data-pretable-checks] [aria-live]"),
  ).not.toHaveTextContent("closed groups");
  expect(checks().collapsed).toBe(0);
  expect(onCheckedRowsChange).toHaveBeenCalledTimes(1);
});

test("one settled announcement for an immediately accepted controlled gesture includes scope and hidden count", async () => {
  const model = local();
  model.collapseAll();
  function Controlled() {
    const [value, setValue] = useState<PretableCheckedRowsValue | null>(null);
    return (
      <PretableSurface
        {...props}
        model={model}
        state={{ checkedRows: value }}
        onCheckedRowsChange={(change) => setValue(change.value)}
      />
    );
  }
  render(<Controlled />);
  const speech = () =>
    document.querySelector("[data-pretable-checks] [aria-live]");
  fireEvent.click(group("West"));
  expect(ids()).toEqual([7, 8]);
  expect(speech()).toHaveTextContent(/West.*2 checked.*2 in closed groups/);
  act(() => model.expandAll());
  expect(speech()).toHaveTextContent("");
});

test("keyboard and imperative group commands announce affected branch, not global scope", () => {
  const model = local();
  model.collapseAll();
  render(<PretableSurface {...props} model={model} />);
  const cell = group("West").closest("[role=row]")!.lastElementChild!;
  fireEvent.click(cell);
  fireEvent.keyDown(cell, { key: " ", shiftKey: true });
  expect(
    document.querySelector("[data-pretable-checks] [aria-live]"),
  ).toHaveTextContent(/West.*2 checked/);
  const ref = handle.getState().focus.ref;
  if (ref?.kind !== "group") throw Error("Expected group focus");
  act(() => handle.toggleMatchingGroup(ref.groupId));
  expect(
    document.querySelector("[data-pretable-checks] [aria-live]"),
  ).toHaveTextContent(/West.*0 checked/);
});

test("same commit stale report cannot expose deleted records while the checked set is reconciling", async () => {
  const many = Array.from({ length: 10002 }, (_, id) => ({ ...rows[0]!, id }));
  const model = createLocalRowModel({ rows: many, columns });
  render(<PretableSurface {...props} model={model} />);
  act(() => handle.toggleAllMatching());
  await expect.poll(() => checks().busy).toBe(false);
  act(() => model.applyTransaction({ remove: [7] }));
  expect(handle.checkedRows).toBeUndefined();
  expect(
    document.querySelector("[data-pretable-checks-status]")?.textContent ?? "",
  ).not.toContain("10002");
  await expect.poll(() => handle.checkedRows?.checked).toBe(many.length - 1);
});
test("pending output announcements retire with the grant", async () => {
  const messages = { exportAnnouncement: () => "private result" };
  const view = render(
    <PretableSurface {...flat} saveFile={() => {}} messages={messages} />,
  );
  act(() => handle.toggleAllMatching());
  selected();
  await act(async () => {});
  view.rerender(
    <PretableSurface
      {...flat}
      rowSelectionColumn={{
        enabled: true,
        groupSelection: { ...grant, generation: 1 },
      }}
    />,
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 550));
  });
  expect(
    document.querySelector("[data-pretable-live-region]"),
  ).not.toHaveTextContent("private result");
});

test("the focused header button still owns ArrowDown", () => {
  render(<PretableSurface {...flat} />);
  const cell = screen.getAllByRole("gridcell", { name: "Seattle" })[0]!;
  fireEvent.focus(cell);
  fireEvent.keyDown(cell, { key: "ArrowUp" });
  const header = document.querySelector<HTMLElement>(
    "[data-pretable-header-cell][data-pretable-focused=true]",
  )!;
  fireEvent.keyDown(header, { key: "ArrowDown" });
  expect(handle.getState().focus.ref).toEqual({ kind: "data", rowId: 7 });
});

test("matching group and data positions use logical offsets and counts inherit their translated direction", () => {
  const model = local();
  model.expandAll();
  render(
    <div dir="rtl">
      <PretableSurface {...props} model={model} />
    </div>,
  );
  const count = document.querySelector<HTMLElement>(
    "[data-pretable-checked-count]",
  )!;
  expect(count.firstElementChild).toHaveAttribute("dir", "auto");
  expect(
    count.closest<HTMLElement>("[role=gridcell]")!.style.insetInlineStart,
  ).toBe("48px");
  expect(
    document.querySelector<HTMLElement>("[data-pretable-row-select-header]")!
      .style.insetInlineStart,
  ).toBe("0px");
});
test("cold collapsed treegrid has one group tab stop for Shift+Space", () => {
  const model = local();
  model.collapseAll();
  render(<PretableSurface {...props} model={model} />);
  const entries = screen
    .getByRole("treegrid")
    .querySelectorAll<HTMLElement>('[tabindex="0"]');
  expect(entries).toHaveLength(1);
  expect(entries[0]).toHaveAttribute("data-pretable-group-cell");
  fireEvent.focus(entries[0]!);
  fireEvent.keyDown(entries[0]!, { key: " ", shiftKey: true });
  expect(ids().length).toBeGreaterThan(0);
});
test("coarse matching targets fit inside compact rows, including headings", () => {
  const model = local();
  model.expandAll();
  render(
    <PretableSurface
      {...props}
      model={model}
      viewportStyle={
        {
          "--pretable-row-height": "32px",
          "--pretable-check-target": "45px",
        } as React.CSSProperties
      }
    />,
  );
  expect(group("West").closest("[role=row]")).toHaveAttribute(
    "data-pretable-row-height",
    "45",
  );
  expect(leaves()[0]!.closest("[role=row]")).toHaveAttribute(
    "data-pretable-row-height",
    "45",
  );
});

test("RTL check column stays leading with Quick Filter enabled", () => {
  render(
    <div dir="rtl">
      <PretableSurface
        {...flat}
        quickFilter={{
          coverage: "complete",
          generation: 0,
          columns: [{ id: "status", source: "display" }],
        }}
      />
    </div>,
  );
  expect(
    document.querySelector<HTMLElement>("[data-pretable-row-select-header]")!
      .style.insetInlineStart,
  ).toBe("0px");
});
test("column group and summary cells use the same logical offsets", () => {
  render(
    <div dir="rtl">
      <PretableSurface
        {...flat}
        summaries={{ all: { authority: "engine" } }}
        columnGroups={[
          { id: "place", header: "Place", children: ["region", "city"] },
        ]}
      />
    </div>,
  );
  for (const selector of [
    '[data-pretable-column-group="place"]',
    '[data-pretable-summary-column="region"]',
  ]) {
    expect(
      document.querySelector<HTMLElement>(selector)!.style.insetInlineStart,
    ).toBe("48px");
  }
});
test("direct commands respect editor ownership, visible-only scope and cell projection round trips", () => {
  const model = local();
  model.collapseAll();
  render(<PretableSurface {...props} model={model} />);
  act(() => handle.selectAllVisibleRows());
  expect(ids()).toEqual([]);
  act(() => model.expandAll());
  act(() =>
    handle.beginEdit({ rowId: 7, columnId: "status", value: "Pending" }),
  );
  act(() => handle.toggleAllMatching());
  expect(ids()).toEqual([]);
  act(() => handle.cancelEdit());
  act(() => handle.selectAllVisibleRows());
  expect(ids()).toEqual([7, 8, 9]);
  const selection = handle.getState().selection;
  act(() => handle.setSelection({ ...selection, anchor: null, ranges: [] }));
  expect(handle.getState().selection.rows.kind).toBe("explicit");
  expect(ids()).toEqual([7, 8, 9]);
});

test("explicit all-row and ID export remain available while onlySelected is blocked", () => {
  const saveFile = vi.fn();
  render(<PretableSurface {...flat} saveFile={saveFile} />);
  selected();
  expect(saveFile).not.toHaveBeenCalled();
  act(() => handle.exportCsv({ rowIds: new Set(["7"]) }));
  expect(saveFile.mock.calls[0]![0].text).toContain("Fulfilled");
  expect(saveFile.mock.calls[0]![0].text).not.toContain("Pending");
  act(() => handle.exportCsv());
  expect(saveFile.mock.calls[1]![0].text).toContain("Boston");
  expect(saveFile.mock.calls[1]![0].text).toContain("Fulfilled");
});

test("the progress message names a matching-all action once", () => {
  const many = Array.from({ length: 10002 }, (_, id) => ({ ...rows[0]!, id }));
  render(<PretableSurface {...flat} rows={many} />);
  fireEvent.click(button("Check all matching"));
  expect(
    document.querySelector("[data-pretable-checks-status]"),
  ).toHaveTextContent("Checking all matching rows…");
});

test("a retained legacy facade cannot dispatch a selected export after migration", () => {
  const legacy = { ...flat, rowSelectionColumn: { enabled: true } as const };
  const view = render(<PretableSurface {...legacy} />);
  const old = handle;
  const saveFile = vi.fn();
  view.rerender(<PretableSurface {...flat} saveFile={saveFile} />);
  act(() => old.exportCsv({ onlySelected: true }));
  expect(saveFile).not.toHaveBeenCalled();
});

test("a controlled reset on the same model clears checks and accepts a fresh gesture", () => {
  const model = local();
  const changes: PretableCheckedRowsChange<Order["id"]>[] = [];
  const setup = {
    ...props,
    model,
    onCheckedRowsChange: (change: PretableCheckedRowsChange<Order["id"]>) =>
      changes.push(change),
  };
  const view = render(
    <PretableSurface {...setup} state={{ checkedRows: null }} />,
  );
  fireEvent.click(group("West"));
  view.rerender(
    <PretableSurface {...setup} state={{ checkedRows: changes[0]!.value }} />,
  );
  expect(ids()).toEqual([7, 8]);
  view.rerender(<PretableSurface {...setup} state={{ checkedRows: null }} />);
  expect(ids()).toEqual([]);
  fireEvent.click(group("East"));
  expect(changes).toHaveLength(2);
  view.rerender(
    <PretableSurface {...setup} state={{ checkedRows: changes[1]!.value }} />,
  );
  expect(ids()).toEqual([9]);
});

test("scrolled RTL column drag resolves the target from the leading edge", () => {
  const order = vi.fn();
  const wide = columns.map((column) => ({ ...column, widthPx: 200 }));
  render(
    <div dir="rtl">
      <PretableSurface
        {...flat}
        columns={wide}
        onGridReady={undefined}
        onColumnOrderChange={order}
      />
    </div>,
  );
  const viewport = document.querySelector<HTMLElement>(
    "[data-pretable-scroll-viewport]",
  )!;
  Object.defineProperty(viewport, "clientWidth", { value: 400 });
  vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue(
    new DOMRect(50, 0, 400, 400),
  );
  viewport.scrollLeft = -150;
  fireEvent.scroll(viewport);
  const header = screen.getByLabelText("Sort Region");
  fireEvent.pointerDown(header, {
    pointerId: 1,
    button: 0,
    clientX: 370,
    clientY: 10,
  });
  // 330px from the right + 150px scrolled is inside Status, before its midpoint.
  fireEvent.pointerMove(header, { pointerId: 1, clientX: 120, clientY: 10 });
  const indicator = document.querySelector<HTMLElement>(
    "[data-pretable-reorder-drop-indicator]",
  )!;
  expect(indicator.style.insetInlineStart).toBe("448px");
  fireEvent.pointerUp(header, { pointerId: 1, clientX: 120, clientY: 10 });
  expect(order).toHaveBeenCalledWith(["city", "region", "status"]);
});

test("custom body links own Shift+Space and Select All", () => {
  render(
    <PretableSurface
      {...flat}
      renderBodyCell={() => <a href="/order">Order</a>}
    />,
  );
  const link = screen.getAllByRole("link")[0]!;
  fireEvent.focus(link);
  expect(fireEvent.keyDown(link, { shiftKey: true, key: " " })).toBe(true);
  expect(fireEvent.keyDown(link, { ctrlKey: true, key: "a" })).toBe(true);
  expect(ids()).toEqual([]);
});

test("a direct toggle below a closed ancestor announces the matching subgroup", async () => {
  const model = local();
  model.expandAll();
  render(<PretableSurface {...props} model={model} />);
  const cell = group("West, Portland").closest("[role=row]")!.lastElementChild!;
  fireEvent.click(cell);
  const ref = handle.getState().focus.ref;
  if (ref?.kind !== "group") throw Error("Expected group focus");
  await act(async () => {
    model.collapseAll();
  });
  await expect.poll(() => checks().busy).toBe(false);
  act(() => handle.toggleMatchingGroup(ref.groupId));
  expect(ids()).toEqual([8]);
  expect(
    document.querySelector("[data-pretable-checks] [aria-live]"),
  ).toHaveTextContent(/West, Portland.*1 checked/);
});
test("partial span and replacement feedback distinguish scope from matching-all", () => {
  render(<PretableSurface {...flat} />);
  const speech = () =>
    document.querySelector("[data-pretable-checks] [aria-live]");
  act(() => handle.selectRowRange(7, 8));
  expect(speech()).toHaveTextContent(/Displayed rows.*3 checked/);
  act(() => handle.setRowSelection({ kind: "explicit", rowIds: [7] }));
  expect(speech()).toHaveTextContent(/Checks replaced.*1 checked/);
});

const search = {
  coverage: "complete",
  generation: 0,
  columns: [
    { id: "status", source: "display" },
    { id: "city", source: "display" },
  ],
} as const;
async function applyPending() {
  const input = screen.getByRole("textbox", {
    name: /Quick filter in Orders/i,
  });
  fireEvent.change(input, { target: { value: "Pending" } });
  fireEvent.keyDown(input, { key: "Enter" });
  await expect.poll(() => handle.checkedRows?.total).toBe(3);
  await expect.poll(() => handle.checkedRows?.busy).toBe(false);
}

test.each(["rows", "model"])(
  "Quick Filter column changes retain checks in %s mode",
  async (mode) => {
    const changed = vi.fn();
    if (mode === "rows")
      render(
        <PretableSurface
          {...flat}
          quickFilter={search}
          onCheckedRowsChange={changed}
        />,
      );
    else
      render(
        <PretableSurface
          {...props}
          model={createLocalRowModel({ rows, columns, quickFilter: search })}
          onCheckedRowsChange={changed}
        />,
      );
    await applyPending();
    act(() => handle.toggleRowSelection(7));
    expect(ids()).toEqual([7]);
    const token = checks().value;
    act(() => handle.setColumnVisible("city", false));
    await expect.poll(() => handle.checkedRows?.busy).toBe(false);
    expect(ids()).toEqual([7]);
    expect(checks().value).toBe(token);
    expect(checks()).toMatchObject({ checked: 1, matching: 1, total: 3 });
    act(() => handle.setColumnVisible("status", false));
    expect(handle.checkedRows).toBeUndefined();
    expect(document.querySelector("[data-pretable-checks]")).toBeNull();
    act(() => handle.toggleAllMatching());
    act(() => handle.setColumnVisible("city", true));
    await expect.poll(() => handle.checkedRows?.busy).toBe(false);
    expect(ids()).toEqual([7]);
    expect(checks()).toMatchObject({ checked: 1, matching: 0, total: 0 });
    expect(changed).toHaveBeenCalledTimes(1);
  },
);

test("pending proposals retire during Quick Filter rebind and a new grant discards accepted checks", async () => {
  const changes: PretableCheckedRowsChange<Order["id"]>[] = [];
  const setup = {
    ...flat,
    quickFilter: search,
    onCheckedRowsChange: (change: PretableCheckedRowsChange<Order["id"]>) =>
      changes.push(change),
  };
  const view = render(
    <PretableSurface {...setup} state={{ checkedRows: null }} />,
  );
  await applyPending();
  act(() => handle.toggleRowSelection(7));
  view.rerender(
    <PretableSurface {...setup} state={{ checkedRows: changes[0]!.value }} />,
  );
  act(() => handle.toggleRowSelection(8));
  act(() => handle.setColumnVisible("city", false));
  await expect.poll(() => handle.checkedRows?.busy).toBe(false);
  view.rerender(
    <PretableSurface {...setup} state={{ checkedRows: changes[1]!.value }} />,
  );
  expect(ids()).toEqual([7]);
  act(() => handle.setColumnVisible("status", false));
  expect(handle.checkedRows).toBeUndefined();
  view.rerender(
    <PretableSurface
      {...setup}
      state={{ checkedRows: changes[0]!.value }}
      rowSelectionColumn={{
        enabled: true,
        groupSelection: { ...grant, generation: 1 },
      }}
    />,
  );
  act(() => handle.setColumnVisible("status", true));
  await expect.poll(() => handle.checkedRows?.busy).toBe(false);
  expect(ids()).toEqual([]);
  expect(changes).toHaveLength(2);
});

test("regrouping that auto-hides a Quick Filter column preserves accepted membership", async () => {
  const model = createLocalRowModel({ rows, columns, quickFilter: search });
  render(<PretableSurface {...props} model={model} hideGroupedColumns />);
  await applyPending();
  act(() => handle.toggleRowSelection(7));
  await act(async () => {
    await model.setQuery({
      filters: [],
      sort: [],
      rowGroups: [{ columnId: "city" }],
      quickFilterText: "Pending",
    }).finished;
  });
  await expect.poll(() => handle.checkedRows?.busy).toBe(false);
  expect(group("Seattle")).toHaveAttribute("aria-checked", "true");
  expect(ids()).toEqual([7]);
});

test("replacing the Quick Filter grant retires suspended membership", async () => {
  const view = render(<PretableSurface {...flat} quickFilter={search} />);
  await applyPending();
  act(() => handle.toggleRowSelection(7));
  act(() => handle.setColumnVisible("status", false));
  act(() => handle.setColumnVisible("city", false));
  expect(handle.checkedRows).toBeUndefined();
  view.rerender(
    <PretableSurface {...flat} quickFilter={{ ...search, generation: 1 }} />,
  );
  act(() => handle.setColumnVisible("status", true));
  await expect.poll(() => handle.checkedRows?.busy).toBe(false);
  expect(ids()).toEqual([]);
});
