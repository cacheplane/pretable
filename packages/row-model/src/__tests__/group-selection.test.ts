import { expect, test, vi } from "vitest";
import { getLocalRowModelSlotInternalsForTesting } from "../create-local-row-model";
import { createColumnHelper, createLocalRowModel } from "../index";

const rows = [
  { id: 7, region: "West", city: "Seattle", status: "Pending" },
  { id: "7", region: "West", city: "Seattle", status: "Fulfilled" },
  { id: 8, region: "West", city: "Portland", status: "Pending" },
  { id: 9, region: "East", city: "Boston", status: "Pending" },
];
type Order = (typeof rows)[number];
const helper = createColumnHelper<Order>();
const columns = [
  helper.accessor("region", { type: "text" }),
  helper.accessor("city", { type: "text" }),
  helper.accessor("status", { type: "text" }),
] as const;
const query = {
  rowGroups: [{ columnId: "region" }, { columnId: "city" }],
  filters: [{ columnId: "status", operator: "equals", value: "Pending" }],
  sort: [],
} as const;

test("closed branches expose committed matching slots independently of visible rows", () => {
  const model = createLocalRowModel({ rows, columns, query });
  model.collapseAll();
  const snapshot = model.getState().snapshot;
  const source = snapshot.ɵgroupSelection!;
  expect(source).toBeDefined();
  const slot = source.slotOf(7)!;
  const hidden = source.slotOf("7")!;
  expect(source.idAt(slot)).toBe(7);
  expect(source.idAt(hidden)).toBe("7");
  expect(source.idAt(source.capacity)).toBeUndefined();
  expect(source.matches(slot)).toBe(true);
  expect(source.matches(hidden)).toBe(false);
  const [seattle, west] = source.ancestors(slot);
  expect(source.ancestors(hidden)).toEqual([seattle, west]);
  expect(source.total(west)).toBe(2);
  expect(source.total(seattle)).toBe(1);
  expect(source.total()).toBe(3);
  expect(Array.from(source.matchingSlots(west), source.idAt).sort()).toEqual([
    7, 8,
  ]);
  expect(source.expanded(west!)).toBe(false);
  expect(source.visible(slot)).toBe(false);
  expect(snapshot.visibleDataRowCount).toBe(0);
  expect(snapshot.ɵslotOfRowId!(7)).toBeUndefined();
  expect(snapshot.ɵslotCapacity!()).toBeUndefined();
  expect(snapshot.ɵvisibleSlotRange!(0, 2)).toBeUndefined();
  model.expandAll();
  const open = model.getState().snapshot.ɵgroupSelection!;
  expect(open.visible(slot)).toBe(true);
  expect(open.visible(hidden)).toBe(false);
  expect(source.visible(slot)).toBe(false);
});

test("flat matching slots are immutable across slot reuse", () => {
  const model = createLocalRowModel({
    rows,
    columns,
    query: { ...query, rowGroups: [] },
  });
  const source = model.getState().snapshot.ɵgroupSelection!;
  expect(source).toBeDefined();
  expect(Array.from(source.matchingSlots(), source.idAt)).toEqual([7, 8, 9]);
  expect(source.ancestors(source.slotOf(7)!)).toEqual([]);
  expect(source.visible(source.slotOf("7")!)).toBe(false);
  model.applyTransaction({ remove: [7] });
  model.applyTransaction({ add: [{ ...rows[0]!, id: 21 }] });
  const next = model.getState().snapshot.ɵgroupSelection!;
  expect(next.slotOf(21)).toBe(source.slotOf(7));
  expect(source.idAt(next.slotOf(21)!)).toBe(7);
  expect(next.slotOf(7)).toBeUndefined();
});

test("Quick Filter uses the committed verdict without reading display values again", () => {
  const read = vi.fn((row: Order) => row.city);
  const model = createLocalRowModel({
    columns,
    rows,
    transitionClock: () => 0,
    query: { ...query, quickFilterText: "Sea" },
    quickFilter: {
      coverage: "complete",
      generation: 0,
      columns: [{ id: "city", source: "display" }],
    },
  });
  expect(model.getState().snapshot.ɵgroupSelection).toBeUndefined();
  const owner = {};
  model.ɵquickFilter!.bind(owner, {
    scope: {},
    locale: "en-US",
    columns: [{ id: "city", accessor: columns[1].accessor, read }],
  });
  read.mockClear();
  const source = model.getState().snapshot.ɵgroupSelection!;
  expect(source).toBeDefined();
  expect(source.total()).toBe(1);
  expect(Array.from(source.matchingSlots(), source.idAt)).toEqual([7]);
  expect(source.matches(source.slotOf(8)!)).toBe(false);
  expect(read).not.toHaveBeenCalled();
  model.ɵquickFilter!.detach(owner);
  expect(model.getState().snapshot.ɵgroupSelection).toBeUndefined();
});

test("external authority has no complete selection capability", () => {
  for (const options of [
    { ɵsortAuthority: "external" },
    { ɵfilterAuthority: "external" },
  ] as const) {
    const model = createLocalRowModel({ rows, columns, ...options });
    expect(model.getState().snapshot.ɵgroupSelection).toBeUndefined();
  }
});

test("membership identity survives only presentation changes", async () => {
  const model = createLocalRowModel({
    rows,
    columns,
    query,
    transitionClock: () => 0,
  });
  const source = () => model.getState().snapshot.ɵgroupSelection!;
  const identity = source().identity;
  expect(identity).toBeDefined();
  model.expandAll();
  expect(source().identity).toBe(identity);
  const [, west] = source().ancestors(source().slotOf(7)!);
  model.setGroupExpanded(west!, false);
  expect(source().identity).toBe(identity);
  model.applyTransaction({ update: [{ id: 7, changes: { region: "East" } }] });
  const moved = source().identity;
  expect(moved).not.toBe(identity);
  await model.setQuery({ ...query, filters: [] }).finished;
  expect(source().identity).not.toBe(moved);
});

test("reordering leaves initial source-order keys compact and carries later insert revisions", () => {
  const model = createLocalRowModel({ rows, columns });
  const inserted = { ...rows[0]!, id: 11 };
  model.applyTransaction({ remove: [9] });
  const { revision } = model.applyTransaction({ add: [inserted] });
  model.setRows([inserted, ...rows]);
  const { sourceOrder } = getLocalRowModelSlotInternalsForTesting(model).root;
  expect(sourceOrder.get(7)).not.toHaveProperty("joinedRevision");
  expect(sourceOrder.get(11)?.joinedRevision).toBe(revision);
});

test("empty model ingestion and later growth use no age field on fresh slots", () => {
  const model = createLocalRowModel({ rows: [] as typeof rows, columns });
  model.setRows(rows.slice(1));
  model.applyTransaction({ add: [rows[0]!] });
  const { sourceOrder } = getLocalRowModelSlotInternalsForTesting(model).root;
  for (const entry of sourceOrder.entries())
    expect(entry).not.toHaveProperty("joinedRevision");
});

test("saved leaves include filtered records and stay bound to their own report", () => {
  const model = createLocalRowModel({ rows, columns, query });
  const read = () => model.getState().snapshot.ɵgroupSelection!;
  const before = read();
  const hidden = before.slotOf("7")!;
  const visible = before.slotOf(7)!;
  expect(before.recordAt(hidden)).toMatchObject({ row: rows[1], rowId: "7" });
  expect(before.recordAt(before.capacity)).toBeUndefined();
  model.applyTransaction({
    update: [{ id: "7", changes: { city: "Boston" } }],
  });
  const changed = read();
  expect(changed.recordAt(visible)).toBe(before.recordAt(visible));
  expect(changed.recordAt(hidden)?.row.city).toBe("Boston");
  expect(before.recordAt(hidden)?.row.city).toBe("Seattle");
  model.applyTransaction({ remove: ["7"] });
  expect(read().recordAt(hidden)).toBeUndefined();
  model.applyTransaction({ add: [rows[1]!] });
  expect(read().recordAt(hidden)).not.toBe(before.recordAt(hidden));
  expect(read().recordAt(hidden)?.rowId).toBe("7");
});

test("only saved record commits advance the continuity counter", async () => {
  const model = createLocalRowModel({ rows, columns, query });
  const saved = () => model.getState().snapshot.ɵgroupSelection!.savedRevision;
  expect(saved()).toBe(0);
  model.applyTransaction({ update: [{ id: 7, changes: { city: "Boston" } }] });
  expect(saved()).toBe(1);
  model.expandAll();
  model.collapseAll();
  await model.setQuery({ ...query, filters: [] }).finished;
  expect(saved()).toBe(1);
  model.setRows(rows);
  expect(saved()).toBe(2);
});
