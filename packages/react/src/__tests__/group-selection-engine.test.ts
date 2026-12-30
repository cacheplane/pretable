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

const orders = [
  ...Array.from({ length: 12 }, (_, i) => ({
    ...rows[0]!,
    id: i + 1,
    city: ["Seattle", "Portland", "Oakland"][Math.floor(i / 4)]!,
    held: i === 1 || i === 7,
  })),
  { ...rows[1]!, held: false },
];
const orderColumns = createColumnHelper<(typeof orders)[number]>();
const policyColumns = [
  orderColumns.accessor("region", { type: "text" }),
  orderColumns.accessor("city", { type: "text" }),
  orderColumns.accessor("status", { type: "text" }),
] as const;
function policyFixture() {
  const model = createLocalRowModel({
    rows: orders,
    columns: policyColumns,
    query,
    initialExpansion: { kind: "collapsed" },
  });
  const snapshot = model.getState().snapshot;
  const source = snapshot.ɵgroupSelection!;
  const [city, region] = source.ancestors(source.slotOf(1)!);
  const eligibility = vi.fn(({ row, rowId }) => {
    if (row.id !== rowId) throw new Error("bad identity");
    return row.held ? { eligible: false, reason: "On hold" } : true;
  });
  const base = createCheckedRows(snapshot);
  const ready = run(base, { kind: "report", snapshot, eligibility });
  return {
    model,
    snapshot,
    base,
    city: city!,
    region: region!,
    eligibility,
    ready,
  };
}

test("closed nested checks count only eligible matches while retaining hidden checks", () => {
  const { ready, city, region, snapshot, eligibility } = policyFixture();
  expect(ready).toMatchObject({ total: 12, eligible: 10, matching: 0 });
  expect(ready.isEligible("7")).toBe(true);
  expect(ready.isEligible(2)).toBe(false);
  expect(ready.isEligible(99)).toBe(false);
  expect(eligibility).toHaveBeenCalledTimes(13);
  const hidden = run(ready, { kind: "leaf", rowId: "7" });
  const all = run(hidden, { kind: "matching", groupId: region });
  expect(snapshot.visibleDataRowCount).toBe(0);
  expect(all).toMatchObject({
    total: 12,
    eligible: 10,
    matching: 10,
    collapsed: 10,
  });
  expect([...all.ids]).toEqual([1, 3, 4, 5, 6, 7, 9, 10, 11, 12, "7"]);
  expect(all.group(region)).toEqual({ checked: 10, total: 12, eligible: 10 });
  expect(all.group(city)).toEqual({ checked: 3, total: 4, eligible: 3 });
  expect([...run(all, { kind: "matching" }).ids]).toEqual(["7"]);
  expect([...run(all, { kind: "matching", groupId: region }).ids]).toEqual([
    "7",
  ]);
  expect(run(all, { kind: "leaf", rowId: 2 })).toBe(all);
  expect(eligibility).toHaveBeenCalledTimes(13);
  expect(all.reason(2)).toBe("On hold");
  expect(all.reason(1)).toBeUndefined();
  expect(eligibility).toHaveBeenCalledTimes(14);
});

test("add, clear and replacement respect the policy, exclusions and typed IDs", () => {
  const { ready, base, snapshot, city } = policyFixture();
  const added = run(ready, { kind: "add", ids: [1, 2, 3, 999] });
  expect([...added.ids]).toEqual([1, 3]);
  expect(run(added, { kind: "add", ids: [8] })).toBe(added);
  const replaced = run(added, {
    kind: "replace",
    ids: [7, 2, "7", 8, 9],
    excludedIds: [7, 2],
  });
  expect([...replaced.ids]).toEqual([9, "7"]);
  expect(run(replaced, { kind: "replace", ids: [8] }).ids.size).toBe(0);
  expect(run(replaced, { kind: "clear" }).eligible).toBe(10);
  const denied = run(base, {
    kind: "report",
    snapshot,
    eligibility: () => false,
  });
  expect(denied.eligible).toBe(0);
  expect(denied.group(city)).toEqual({ checked: 0, total: 4, eligible: 0 });
  expect(run(denied, { kind: "matching", groupId: city })).toBe(denied);
  expect(run(denied, { kind: "matching" })).toBe(denied);
  expect(run(denied, { kind: "leaf", rowId: "7" })).toBe(denied);
  expect(ready.eligible).toBe(10);
  expect(base.eligible).toBe(12);
  expect(base.group(city).eligible).toBe(4);
});

test("reuse decisions across filters and disclosure, prune hidden holds and reinsertions", async () => {
  const { ready, eligibility, model } = policyFixture();
  const report = (current: typeof ready) =>
    run(current, { kind: "report", snapshot: model.getState().snapshot });
  const selected = run(ready, { kind: "add", ids: [1, 3, "7"] });
  model.expandAll();
  expect(report(selected).collapsed).toBe(0);
  await model.setQuery({ ...query, filters: [] }).finished;
  const unfiltered = report(selected);
  expect(unfiltered).toMatchObject({ eligible: 11, total: 13, matching: 3 });
  await model.setQuery(query).finished;
  const filtered = report(unfiltered);
  expect(filtered.matching).toBe(2);
  expect(eligibility).toHaveBeenCalledTimes(13);
  model.applyTransaction({ update: [{ id: "7", changes: { held: true } }] });
  const hiddenHold = report(filtered);
  expect([...hiddenHold.ids]).toEqual([1, 3]);
  expect(eligibility).toHaveBeenCalledTimes(14);
  expect(run(hiddenHold, { kind: "leaf", rowId: "7" })).toBe(hiddenHold);
  model.applyTransaction({ remove: [1] });
  model.applyTransaction({ add: [orders[0]!] });
  expect([...report(hiddenHold).ids]).toEqual([3]);
  expect(eligibility).toHaveBeenCalledTimes(15);
});

test("reconciliation through an interrupted hold cannot restore a released check", () => {
  const { ready, model } = policyFixture();
  const all = run(ready, { kind: "matching" });
  model.applyTransaction({ update: [{ id: 3, changes: { held: true } }] });
  const hold = model.getState().snapshot;
  model.applyTransaction({ update: [{ id: 3, changes: { held: false } }] });
  const released = run(all, {
    kind: "report",
    snapshot: model.getState().snapshot,
    through: [hold],
  });
  expect(released).toMatchObject({ eligible: 10, matching: 9 });
  expect(released.ids.has(3)).toBe(false);
  expect(all.ids.has(3)).toBe(true);
});

test.each([
  () => null,
  () => 1,
  () => ({}),
  () => ({ eligible: true }),
  () => ({ eligible: false, reason: 3 }),
  async () => true,
  async () => {
    throw Error("private");
  },
  () => {
    throw Error("private");
  },
])(
  "invalid availability fails closed without publishing an answer",
  (eligibility) => {
    const { snapshot, empty } = fixture();
    const work = prepareChecks(empty, {
      kind: "report",
      snapshot,
      eligibility,
    });
    expect(() => work.step()).toThrow("Couldn’t check availability");
    expect(() => work.step()).toThrow(/no longer active/);
    expect(empty.ids.size).toBe(0);
  },
);

test("evaluation and large branch counts are bounded and cancellation is atomic", () => {
  const model = createLocalRowModel({
    columns,
    query,
    rows: Array.from({ length: 10002 }, (_, id) => ({ ...rows[0]!, id })),
  });
  const snapshot = model.getState().snapshot;
  const base = createCheckedRows(snapshot);
  const eligibility = vi.fn(({ rowId }) => rowId % 2 === 0);
  const action = { kind: "report", snapshot, eligibility } as const;
  const cancelled = prepareChecks(base, action);
  const frozen = vi.spyOn(performance, "now").mockReturnValue(0);
  try {
    expect(cancelled.step()).toBeUndefined();
    expect(eligibility.mock.calls.length).toBeGreaterThan(256);
    expect(eligibility.mock.calls.length).toBeLessThan(10002);
  } finally {
    frozen.mockRestore();
  }
  cancelled.cancel();
  expect(() => cancelled.step()).toThrow();
  expect(() => prepareChecks(base, action, { storageBytes: 1 }).step()).toThrow(
    /narrow/i,
  );
  eligibility.mockClear();
  const work = prepareChecks(base, action);
  let ready;
  do {
    ready = work.step();
  } while (!ready);
  expect(work.peakBytes).toBeGreaterThanOrEqual(
    base.retainedBytes + ready.retainedBytes + work.transientBytes,
  );
  expect(work.peakBytes).toBeLessThan(8 * 1024 * 1024);
  expect(eligibility).toHaveBeenCalledTimes(10002);
  const [city] = snapshot.ɵgroupSelection!.ancestors(1);
  const all = run(ready, { kind: "matching" });
  expect(all.group(city!)).toEqual({
    checked: 5001,
    eligible: 5001,
    total: 10002,
  });
  const partial = prepareChecks(all, { kind: "matching" });
  expect(partial.step()).toBeUndefined();
  partial.cancel();
  expect(all.matching).toBe(5001);
  expect(run(all, { kind: "leaf", rowId: 10 }).group(city!).checked).toBe(5000);
  expect(eligibility).toHaveBeenCalledTimes(10002);
  model.applyTransaction({ update: [{ id: 10, changes: { city: "Boston" } }] });
  const source = model.getState().snapshot.ɵgroupSelection!;
  const matchingSlots = vi.fn(source.matchingSlots);
  const moved = run(all, {
    kind: "report",
    snapshot: { ɵgroupSelection: { ...source, matchingSlots } },
  });
  expect(moved.group(city!)).toEqual({
    checked: 5000,
    eligible: 5000,
    total: 10001,
  });
  expect(matchingSlots).not.toHaveBeenCalled();
  expect(eligibility).toHaveBeenCalledTimes(10003);
});

test("immutable replacement reevaluates only new saved rows even at new slots", () => {
  const { ready, eligibility } = policyFixture();
  const all = run(ready, { kind: "matching" });
  const replacement = createLocalRowModel({
    rows: [...orders]
      .reverse()
      .map((row) => (row.id === 3 ? { ...row, held: true } : row)),
    columns,
    query,
  });
  const fresh = run(all, {
    kind: "report",
    snapshot: replacement.getState().snapshot,
  });
  expect(eligibility).toHaveBeenCalledTimes(14);
  expect(fresh.matching).toBe(9);
  expect(fresh.ids.has(3)).toBe(false);
  expect(fresh.eligible).toBe(9);
  expect(all.eligible).toBe(10);
});

test("a skipped report without continuity proof drops only affected checks", () => {
  const { ready, model } = policyFixture();
  const all = run(ready, { kind: "matching" });
  model.applyTransaction({ update: [{ id: 3, changes: { held: true } }] });
  model.applyTransaction({ update: [{ id: 3, changes: { held: false } }] });
  const released = run(all, {
    kind: "report",
    snapshot: model.getState().snapshot,
  });
  expect(released.ids.has(3)).toBe(false);
  expect(released.matching).toBe(9);
});

test("a changed saved record can invalidate evaluation without altering its predecessor", () => {
  const { snapshot, base, model } = policyFixture();
  const eligibility = ({ row }: { row: object }) => {
    if ("status" in row && row.status === "Unknown") throw Error("private");
    return true;
  };
  const ready = run(base, { kind: "report", snapshot, eligibility });
  const all = run(ready, { kind: "matching" });
  model.applyTransaction({
    update: [{ id: 3, changes: { status: "Unknown" } }],
  });
  expect(() =>
    run(all, { kind: "report", snapshot: model.getState().snapshot }),
  ).toThrow("Couldn’t check availability");
  expect(all.matching).toBe(12);
  expect(all.ids.has(3)).toBe(true);
});

test("query and disclosure revisions between saves cannot revoke a valid check", async () => {
  const { model, ready } = policyFixture();
  const all = run(ready, { kind: "matching" });
  model.expandAll();
  model.applyTransaction({ update: [{ id: 3, changes: { city: "Boston" } }] });
  await model.setQuery({ ...query, filters: [] }).finished;
  const next = run(all, {
    kind: "report",
    snapshot: model.getState().snapshot,
  });
  expect(next.ids.has(3)).toBe(true);
  expect(next.matching).toBe(10);
});

test("restoring a previously saved object cannot revive a check after a hold", () => {
  const { model, ready } = policyFixture();
  const all = run(ready, { kind: "matching" });
  model.applyTransaction({ update: [{ id: 3, changes: { held: true } }] });
  model.setRows(orders);
  const next = run(all, {
    kind: "report",
    snapshot: model.getState().snapshot,
  });
  expect(next.ids.has(3)).toBe(false);
  expect(next.matching).toBe(9);
});

test("removing the first row and reordering retained objects reuse decisions", () => {
  const { ready, eligibility, model } = policyFixture();
  const all = run(ready, { kind: "matching" });
  eligibility.mockClear();
  const retained = orders.slice(1);
  model.setRows(retained);
  const removed = run(all, {
    kind: "report",
    snapshot: model.getState().snapshot,
  });
  expect(eligibility.mock.calls.length).toBe(0);
  expect(removed.matching).toBe(9);
  expect(removed.eligible).toBe(9);
  expect(removed.ids.has(1)).toBe(false);
  model.setRows([...retained].reverse());
  const reversed = run(removed, {
    kind: "report",
    snapshot: model.getState().snapshot,
  });
  expect(eligibility.mock.calls.length).toBe(0);
  expect([...reversed.ids]).toEqual([...removed.ids]);
  expect(reversed.eligible).toBe(9);
});

test("bulk reordering reuses saved decisions during a full recount", () => {
  const rows = Array.from({ length: 600 }, (_, id) => ({ ...orders[0]!, id }));
  const model = createLocalRowModel({ rows, columns: policyColumns, query });
  const snapshot = model.getState().snapshot;
  const eligibility = vi.fn(({ rowId }) => rowId % 2 === 0);
  const ready = run(createCheckedRows(snapshot), {
    kind: "report",
    snapshot,
    eligibility,
  });
  eligibility.mockClear();
  model.setRows(rows.slice(1).reverse());
  model.expandAll();
  const reversed = run(ready, {
    kind: "report",
    snapshot: model.getState().snapshot,
  });
  expect(eligibility.mock.calls.length).toBe(0);
  expect(reversed.eligible).toBe(299);
  expect(reversed.total).toBe(599);
});

test.each(["initial", "interrupted hold"] as const)(
  "checks the turn deadline after each denied %s decision",
  (phase) => {
    const rows = Array.from({ length: 64 }, (_, id) => ({
      ...orders[0]!,
      id,
      held: false,
    }));
    const held = rows.map((row) => ({ ...row, held: true }));
    const model = createLocalRowModel({
      rows: phase === "initial" ? held : rows,
      columns: policyColumns,
    });
    const snapshot = model.getState().snapshot;
    const base = createCheckedRows(snapshot);
    let elapsed = 0;
    const eligibility = ({ row }: { row: object }) => {
      elapsed += 1;
      return !("held" in row && row.held);
    };
    const initial = { kind: "report", snapshot, eligibility } as const;
    function interrupted() {
      const ready = run(base, initial);
      const all = run(ready, { kind: "matching" });
      model.setRows(held);
      const hold = model.getState().snapshot;
      model.setRows(rows);
      return prepareChecks(all, {
        kind: "report",
        snapshot: model.getState().snapshot,
        through: [hold],
      });
    }
    const work =
      phase === "initial" ? prepareChecks(base, initial) : interrupted();
    elapsed = 0;
    const clock = vi
      .spyOn(performance, "now")
      .mockImplementation(() => elapsed);
    try {
      let result;
      do {
        const start = elapsed;
        result = work.step();
        expect(elapsed - start).toBeLessThanOrEqual(3);
      } while (!result);
      expect(result.ids.size).toBe(0);
      expect(elapsed).toBe(rows.length);
    } finally {
      clock.mockRestore();
    }
  },
);
