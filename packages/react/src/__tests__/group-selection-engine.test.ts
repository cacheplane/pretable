import { expect, test, vi } from "vitest";
import {
  createColumnHelper,
  createLocalRowModel,
  type PretableRowId,
} from "@pretable-internal/row-model";
import {
  createCheckedRows,
  prepareChecks,
  type CheckedRows,
  type CheckAction,
} from "../group-selection/engine";

const rows = [
  { id: 7, region: "West", city: "Seattle", status: "Pending" },
  { id: "7", region: "West", city: "Seattle", status: "Fulfilled" },
  { id: 8, region: "West", city: "Seattle", status: "Pending" },
  { id: 9, region: "East", city: "Boston", status: "Pending" },
];
const helper = createColumnHelper<(typeof rows)[number]>();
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
function fixture() {
  const model = createLocalRowModel({
    rows,
    columns,
    query,
    initialExpansion: { kind: "collapsed" },
  });
  const snapshot = model.getState().snapshot;
  const source = snapshot.ɵgroupSelection!;
  const [seattle, west] = source.ancestors(source.slotOf(7)!);
  const [, east] = source.ancestors(source.slotOf(9)!);
  return {
    model,
    source,
    snapshot,
    seattle: seattle!,
    west: west!,
    east: east!,
    empty: createCheckedRows(snapshot),
  };
}
function run<Id extends PretableRowId>(
  current: CheckedRows<Id>,
  action: CheckAction<Id>,
) {
  const preparation = prepareChecks(current, action);
  let result;
  do {
    result = preparation.step();
  } while (!result);
  return result;
}

test("closed mixed and checked branches update only matching descendants and their ancestors", () => {
  const { empty, west, seattle, east, snapshot } = fixture();
  const first = run(empty, { kind: "matching", groupId: west });
  const checked = first.ids;
  expect(checked.has(7)).toBe(true);
  expect(checked.has("7")).toBe(false);
  expect([...checked]).toEqual([7, 8]);
  expect(first).toMatchObject({ matching: 2, collapsed: 2, total: 3 });
  expect(first.group(west)).toEqual({ checked: 2, total: 2 });
  expect(first.group(east)).toEqual({ checked: 0, total: 1 });
  expect(snapshot.visibleDataRowCount).toBe(0);
  const mixed = run(first, { kind: "leaf", rowId: 8 });
  expect(mixed.group(west)).toEqual({ checked: 1, total: 2 });
  expect(mixed.group(seattle)).toEqual({ checked: 1, total: 2 });
  expect(first.ids.size).toBe(2);
  const full = run(mixed, { kind: "matching", groupId: seattle });
  expect(full.group(west).checked).toBe(2);
  const none = run(full, { kind: "matching", groupId: west });
  expect(none.ids.size).toBe(0);
  expect(none.matching).toBe(0);
});

test("exact replacements, added spans, zero matches and clear preserve typed semantics", async () => {
  const { empty, model } = fixture();
  const first = run(empty, { kind: "replace", ids: ["7", 7, 7, 12] });
  expect([...first.ids.entries()]).toEqual([
    [7, 7],
    ["7", "7"],
  ]);
  const span = run(first, { kind: "add", ids: [7, 8] });
  expect(span.ids.size).toBe(3);
  expect(run(span, { kind: "add", ids: [8] })).toBe(span);
  expect(run(span, { kind: "replace", ids: [8, "7", 7] })).toBe(span);
  const full = run(span, { kind: "matching" });
  expect(full.ids.size).toBe(4);
  const hidden = run(full, { kind: "matching" });
  expect([...hidden.ids]).toEqual(["7"]);
  expect(hidden.matching).toBe(0);
  await model.setQuery({
    ...query,
    filters: [{ columnId: "status", operator: "equals", value: "None" }],
  }).finished;
  const none = run(hidden, {
    kind: "report",
    snapshot: model.getState().snapshot,
  });
  expect(none.total).toBe(0);
  expect(run(none, { kind: "matching" })).toBe(none);
  expect(run(none, { kind: "clear" }).ids.size).toBe(0);
});

test("report transitions retain IDs across expansion, movement, slot reassignment and filters, pruning deletion", async () => {
  const { empty, model, west, east } = fixture();
  const first = run(empty, { kind: "matching", groupId: west });
  const report = (current: typeof first) =>
    run(current, { kind: "report", snapshot: model.getState().snapshot });
  model.expandAll();
  const open = report(first);
  expect(open.collapsed).toBe(0);
  model.setRows(
    [...rows]
      .reverse()
      .map((row) => (row.id === 7 ? { ...row, region: "East" } : row)),
  );
  const moved = report(open);
  expect(moved.group(west)).toEqual({ checked: 1, total: 1 });
  expect(moved.group(east)).toEqual({ checked: 1, total: 2 });
  await model.setQuery({ ...query, filters: [], rowGroups: [] }).finished;
  const flat = report(moved);
  expect(flat).toMatchObject({ matching: 2, total: 4, collapsed: 0 });
  model.applyTransaction({ remove: [7] });
  model.applyTransaction({ add: [{ ...rows[0]!, id: 21 }] });
  const pruned = report(flat);
  expect([...pruned.ids]).toEqual([8]);
  model.applyTransaction({ add: [rows[0]!] });
  expect([...report(pruned).ids]).toEqual([8]);
  expect([...first.ids]).toEqual([7, 8]);
});

test("cancelled or failed preparations never expose partial changes", () => {
  const { empty } = fixture();
  function* invalid() {
    yield 7;
    throw new Error("bad input");
  }
  const failed = prepareChecks(empty, { kind: "add", ids: invalid() });
  expect(() => failed.step()).toThrow("bad input");
  expect(() => failed.step()).toThrow();
  const cancelled = prepareChecks(empty, {
    kind: "replace",
    ids: Array(100000).fill(7),
  });
  expect(cancelled.step()).toBeUndefined();
  cancelled.cancel();
  expect(() => cancelled.step()).toThrow();
  expect(empty.ids.size).toBe(0);
  expect(run(empty, { kind: "matching" }).matching).toBe(3);
});

test("missing coverage and insufficient memory refuse the operation atomically", () => {
  expect(() => createCheckedRows({})).toThrow(/complete/i);
  const { empty } = fixture();
  expect(() =>
    prepareChecks(empty, { kind: "matching" }, { storageBytes: 1 }).step(),
  ).toThrow(/narrow/i);
  expect(() =>
    prepareChecks(empty, { kind: "matching" }, { transientBytes: 1 }).step(),
  ).toThrow(/narrow/i);
  expect(() =>
    prepareChecks(empty, { kind: "report", snapshot: {} }).step(),
  ).toThrow(/complete/i);
  expect(empty.ids.size).toBe(0);
});

test("large changes use bounded turns, lazy ID iteration and indexed leaf counts", () => {
  const model = createLocalRowModel({
    columns,
    rows: Array.from({ length: 10002 }, (_, id) => ({ ...rows[0]!, id })),
    query,
  });
  const original = model.getState().snapshot.ɵgroupSelection!;
  const idAt = vi.fn(original.idAt);
  const matchingSlots = vi.fn(original.matchingSlots);
  const empty = createCheckedRows({
    ɵgroupSelection: { ...original, idAt, matchingSlots },
  });
  const [city, west] = original.ancestors(1);
  const pending = prepareChecks(empty, { kind: "matching" });
  expect(pending.step()).toBeUndefined();
  let all;
  do {
    all = pending.step();
  } while (!all);
  expect(all.ids.size).toBe(10002);
  expect(pending.peakBytes).toBeLessThanOrEqual(8 * 1024 * 1024);
  expect(pending.transientBytes).toBeLessThanOrEqual(1024 * 1024);
  idAt.mockClear();
  matchingSlots.mockClear();
  const except = run(all, { kind: "leaf", rowId: 4095 });
  expect(except.group(west!).checked).toBe(10001);
  expect(except.group(city!).checked).toBe(10001);
  expect(matchingSlots).not.toHaveBeenCalled();
  idAt.mockClear();
  const keys = except.ids.keys();
  expect(idAt).not.toHaveBeenCalled();
  expect(keys.next().value).toBe(0);
  expect(idAt).toHaveBeenCalledTimes(1);
  expect([...except.ids]).not.toContain(4095);
  expect(all.ids.has(4095)).toBe(true);
});

test.each(["transactions", "rows"])(
  "a superseded deletion during %s cannot recheck a replacement with the same ID",
  (mode) => {
    const { empty, model } = fixture();
    const selected = run(empty, { kind: "leaf", rowId: 7 });
    if (mode === "transactions") model.applyTransaction({ remove: [7] });
    else model.setRows(rows.slice(1));
    const deletion = prepareChecks(selected, {
      kind: "report",
      snapshot: model.getState().snapshot,
    });
    if (mode === "transactions") model.applyTransaction({ add: [rows[0]!] });
    else model.setRows([...rows.slice(1), rows[0]!]);
    deletion.cancel();
    model.setRows([...rows].map((row) => ({ ...row })));
    const fresh = run(selected, {
      kind: "report",
      snapshot: model.getState().snapshot,
    });
    expect(fresh.ids.has(7)).toBe(false);
    const checkedAgain = run(fresh, { kind: "leaf", rowId: 7 });
    model.setRows([...rows].reverse());
    expect(
      run(checkedAgain, {
        kind: "report",
        snapshot: model.getState().snapshot,
      }).ids.has(7),
    ).toBe(true);
  },
);

test("immutable updates involving a fresh local model preserve membership by ID", () => {
  const { empty } = fixture();
  const first = run(empty, { kind: "leaf", rowId: 7 });
  const next = createLocalRowModel({ columns, rows: rows.slice(1) });
  next.setRows(rows);
  const result = run(first, {
    kind: "report",
    snapshot: next.getState().snapshot,
  });
  expect([...result.ids]).toEqual([7]);
});

test("disclosure alone reuses checked IDs and counts each closed subtree once", () => {
  const { model, empty, seattle, west } = fixture();
  const all = run(empty, { kind: "matching" });
  function disclose(current: typeof all, expected: number) {
    const source = model.getState().snapshot.ɵgroupSelection!;
    const slotOf = vi.fn(source.slotOf);
    const next = run(current, {
      kind: "report",
      snapshot: { ɵgroupSelection: { ...source, slotOf } },
    });
    expect(next.collapsed).toBe(expected);
    expect(next.group(west)).toEqual({ checked: 2, total: 2 });
    expect(slotOf).not.toHaveBeenCalled();
    return next;
  }
  model.expandAll();
  const open = disclose(all, 0);
  model.setGroupExpanded(seattle, false);
  const childClosed = disclose(open, 2);
  model.setGroupExpanded(west, false);
  const parentClosed = disclose(childClosed, 2);
  model.collapseAll();
  disclose(parentClosed, 3);
});

test("admission reserves enough room to disclose or remove every admitted check", () => {
  const { empty, model } = fixture();
  const measure = prepareChecks(empty, { kind: "matching" });
  const full = measure.step()!;
  const budget = 2 * full.retainedBytes + measure.transientBytes;
  const tooSmall = prepareChecks(
    empty,
    { kind: "matching" },
    { storageBytes: budget - 1 },
  );
  expect(() => tooSmall.step()).toThrow(/narrow/i);
  const limits = { storageBytes: budget };
  const accepted = prepareChecks(empty, { kind: "matching" }, limits).step()!;
  model.expandAll();
  const open = prepareChecks(
    accepted,
    { kind: "report", snapshot: model.getState().snapshot },
    limits,
  ).step()!;
  expect(open.collapsed).toBe(0);
  expect(
    prepareChecks(open, { kind: "leaf", rowId: 7 }, limits).step()!.ids.size,
  ).toBe(2);
  expect(
    prepareChecks(open, { kind: "matching" }, limits).step()!.ids.size,
  ).toBe(0);
});

test("a deleted ID reinserted in a fresh slot does not inherit an old check", () => {
  const { empty, model } = fixture();
  const selected = run(empty, { kind: "leaf", rowId: 7 });
  model.applyTransaction({ remove: [7] });
  model.applyTransaction({ add: [{ ...rows[0]!, id: 21 }, rows[0]!] });
  const latest = run(selected, {
    kind: "report",
    snapshot: model.getState().snapshot,
  });
  expect(latest.ids.size).toBe(0);
});

test("replacement exclusions are bounded, exact and idempotent", () => {
  const { empty, west } = fixture();
  const initial = run(empty, { kind: "matching", groupId: west });
  const same = run(initial, {
    kind: "replace",
    ids: [7, 8, 9, 9, "7"],
    excludedIds: [9, "7", 9, 27],
  });
  expect(same).toBe(initial);
  const replace = prepareChecks(initial, {
    kind: "replace",
    ids: [7, 8, 9, "7"],
    excludedIds: Array(10002).fill(7),
  });
  expect(replace.step()).toBeUndefined();
  let next;
  do {
    next = replace.step();
  } while (!next);
  expect([...next.ids]).toEqual(["7", 8, 9]);
  expect(next.matching).toBe(2);
  expect(next.collapsed).toBe(2);
  expect(next.group(west)).toEqual({ checked: 1, total: 2 });
  expect([...initial.ids]).toEqual([7, 8]);
});

test("dense replacements derive counts per branch without probing each row's ancestry", () => {
  const model = createLocalRowModel({
    columns,
    rows: Array.from({ length: 4096 }, (_, id) => ({
      ...rows[0]!,
      id,
      region: id % 2 ? "East" : "West",
    })),
    query,
    initialExpansion: { kind: "collapsed" },
  });
  const source = model.getState().snapshot.ɵgroupSelection!;
  const ancestors = vi.fn(source.ancestors);
  const matches = vi.fn(source.matches);
  const empty = createCheckedRows({
    ɵgroupSelection: { ...source, ancestors, matches },
  });
  const all = run(empty, {
    kind: "replace",
    ids: Array.from({ length: 4096 }, (_, id) => id),
    excludedIds: [1, 2, 4],
  });
  const west = source.ancestors(source.slotOf(0)!)[1]!;
  expect(all.group(west)).toEqual({ checked: 2046, total: 2048 });
  expect(all.matching).toBe(4093);
  expect(all.collapsed).toBe(4093);
  expect(ancestors).not.toHaveBeenCalled();
  expect(matches).not.toHaveBeenCalled();
});
