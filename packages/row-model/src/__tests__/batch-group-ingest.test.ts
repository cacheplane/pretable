import { expect, test, vi } from "vitest";
import { createColumnHelper, createLocalRowModel } from "../index";

const rows = Array.from({ length: 256 }, (_, id) => ({
  id,
  market: id % 4,
  team: Math.floor(id / 4) % 2,
  amount: id % 11,
}));
const column = createColumnHelper<(typeof rows)[number]>();
const query = {
  rowGroups: [{ columnId: "market" }, { columnId: "team" }],
  sort: [{ columnId: "amount", direction: "desc" }],
  filters: [{ columnId: "amount", operator: "gte", value: 4 }],
} as const;

test.each([
  { batch: false, aggregateFilteredRows: false },
  { batch: false, aggregateFilteredRows: true },
  { batch: true, aggregateFilteredRows: false },
  { batch: true, aggregateFilteredRows: true },
])(
  "built-in groups are ordered once and match incremental inserts (batch=$batch, all=$aggregateFilteredRows)",
  ({ batch, aggregateFilteredRows }) => {
    const compare = vi.fn((a: number, b: number) => a - b);
    const options = {
      rows,
      columns: [
        column.accessor("market", { type: "number", compare }),
        column.accessor("team", { type: "number", compare }),
        column.accessor("amount", { type: "number", aggregate: "sum" }),
        column.accessor("least", (row) => row.amount, {
          type: "number",
          aggregate: "min",
        }),
      ],
      query,
      aggregateFilteredRows,
      initialExpansion: { kind: "collapsed" },
    } as const;
    // Transaction inserts build the reference through the persistent updater,
    // independently of the builder used at startup.
    const expected = createLocalRowModel({ ...options, rows: [] });
    expected.applyTransaction({ add: rows });
    compare.mockClear();
    const actual = createLocalRowModel({
      ...options,
      ɵimmutableBatchRows: batch,
    });
    // Four markets with two teams each. Only the twelve finished group
    // nodes need ordering, regardless of how many rows belong to each.
    expect(compare.mock.calls.length).toBeLessThan(12 * 4);
    const check = () => {
      const baseline = expected.getState().snapshot;
      const snapshot = actual.getState().snapshot;
      expect(snapshot.range(0, snapshot.visibleRowCount)).toEqual(
        baseline.range(0, baseline.visibleRowCount),
      );
      expect([...snapshot.ɵgroupSelection!.matchingSlots()]).toEqual([
        ...baseline.ɵgroupSelection!.matchingSlots(),
      ]);
    };
    check();
    for (const model of [actual, expected]) model.expandAll();
    check();
    for (const model of [actual, expected])
      model.applyTransaction({
        update: [{ id: 0, changes: { amount: 9, team: 1 } }],
      });
    check();
  },
);

test.each([false, true])(
  "custom aggregates finalize each team then its market at construction (batch=%s)",
  (batch) => {
    const values: number[] = [];
    const options = {
      rows: [
        { id: 1, market: 0, team: 1, amount: 4 },
        { id: 2, market: 0, team: 0, amount: 8 },
        { id: 3, market: 0, team: 0, amount: 5 },
      ],
      ɵimmutableBatchRows: batch,
      columns: [
        column.accessor("market", { type: "number" }),
        column.accessor("team", { type: "number" }),
        column.accessor("amount", {
          type: "number",
          aggregate: {
            init: () => 0,
            accumulate: (a: number, value: number) => a + value,
            merge: (a: number, b: number) => a + b,
            finalize: (value: number) => {
              values.push(value);
              return value;
            },
          },
        }),
      ],
      query,
    } as const;
    createLocalRowModel(options);
    expect(values).toEqual([4, 4, 8, 12, 13, 17]);
  },
);

// One wide root level and one equally wide set of teams under market zero.
// Market seven and team seven start with no matching leaves.
const width = 128;
const wideRows = Array.from({ length: 2 * width - 1 }, (_, id) => {
  const market = id < width ? id : 0;
  const team = id < width ? 0 : id - width + 1;
  return { id, market, team, amount: market === 7 || team === 7 ? 1 : 5 };
});

test("ordered siblings take linear comparisons at both levels on initial build", () => {
  const market = vi.fn((a: number, b: number) => a - b);
  const team = vi.fn((a: number, b: number) => a - b);
  const model = createLocalRowModel({
    rows: wideRows,
    columns: [
      column.accessor("market", { type: "number", compare: market }),
      column.accessor("team", { type: "number", compare: team }),
      column.accessor("amount", { type: "number" }),
    ],
    query,
    initialExpansion: { kind: "expanded" },
  });
  // Allow two passes over ordered keys. Repeated AVL insertion takes 762 comparisons here.
  expect.soft(market.mock.calls.length).toBeLessThan(2 * width);
  expect.soft(team.mock.calls.length).toBeLessThan(2 * width);
  expect(model.getState().snapshot.visibleDataRowCount).toBe(
    wideRows.length - 2,
  );
});

test("wide tied groups match incremental inserts through expansion and moves", () => {
  const compare = (a: number, b: number) => (a % 3) - (b % 3);
  const options = {
    columns: [
      column.accessor("market", { type: "number", compare }),
      column.accessor("team", { type: "number", compare }),
      column.accessor("amount", { type: "number", aggregate: "sum" }),
    ],
    query,
    initialExpansion: { kind: "expanded" },
  } as const;
  const input = [...wideRows].reverse();
  const actual = createLocalRowModel({ ...options, rows: input });
  const expected = createLocalRowModel({ ...options, rows: [] });
  expected.applyTransaction({ add: input });
  const check = () => {
    const snapshot = actual.getState().snapshot;
    const baseline = expected.getState().snapshot;
    const rows = baseline.range(0, baseline.visibleRowCount);
    expect(snapshot.range(0, snapshot.visibleRowCount)).toEqual(rows);
    expect(rows.map((row) => snapshot.indexOf(row))).toEqual(
      rows.map((_, i) => i),
    );
    return rows;
  };
  const retained = actual.getState().snapshot;
  const before = check();
  const root = before.find(
    (row) =>
      row.kind === "group" && row.columnId === "market" && row.value === 0,
  );
  if (root?.kind !== "group") throw new Error("missing market zero");
  for (const model of [actual, expected])
    model.setGroupExpanded(root.groupId, false);
  check();
  for (const model of [actual, expected]) {
    model.expandAll();
    // Remove market six, reveal market seven, and reveal the hidden team.
    expect(
      model.applyTransaction({
        update: [
          { id: 6, changes: { market: 7 } },
          { id: width - 1 + 7, changes: { amount: 9 } },
        ],
      }).updated,
    ).toBe(2);
  }
  check();
  expect(retained.range(0, retained.visibleRowCount)).toEqual(before);
});

test("cooperative grouping spreads wide sibling ordering over one-unit slices", async () => {
  const tasks: (() => void)[] = [];
  const compare = vi.fn((a: number, b: number) => a - b);
  const options = {
    rows: wideRows,
    columns: [
      column.accessor("market", { type: "number", compare }),
      column.accessor("team", { type: "number", compare }),
      column.accessor("amount", { type: "number", aggregate: "sum" }),
    ],
    initialExpansion: { kind: "expanded" },
  } as const;
  const model = createLocalRowModel({
    ...options,
    transitionMaxUnitsPerSlice: 1,
    transitionScheduler: {
      schedule(run) {
        tasks.push(run);
        return () => {};
      },
    },
  });
  const transition = model.setQuery(query);
  const comparisons: number[] = [];
  while (tasks.length) {
    const before = compare.mock.calls.length;
    tasks.shift()!();
    comparisons.push(compare.mock.calls.length - before);
  }
  await transition.finished;
  // Each edge can walk an AVL path, but neither level can sort in one slice.
  expect(comparisons.filter(Boolean).length).toBeGreaterThan(width);
  expect(Math.max(...comparisons)).toBeLessThanOrEqual(2 * Math.log2(width));
  const expected = createLocalRowModel({ ...options, query }).getState()
    .snapshot;
  const actual = model.getState().snapshot;
  expect(actual.range(0, actual.visibleRowCount)).toEqual(
    expected.range(0, expected.visibleRowCount),
  );
});

test.each([
  { when: "at startup", initial: [-3, -1, "-2", "-4"], later: [] },
  { when: "added", initial: [-5, -1], later: ["-2", -3, -4, -4.5] },
  { when: "revealed", initial: [-5, -1, "-2"], later: [-3, -4, -4.5] },
])(
  "mixed numeric keys preserve group order and ranks when $when",
  ({ when, initial, later }) => {
    const mixed = createColumnHelper<{
      id: number;
      key: string | number;
      amount: number;
    }>();
    const rows = initial.map((key, id) => ({
      key,
      id,
      amount: when === "revealed" && key === "-2" ? 0 : 1,
    }));
    const options = {
      columns: [
        mixed.accessor("key", { type: "number" }),
        mixed.accessor("amount", { type: "number" }),
      ],
      query: {
        rowGroups: [{ columnId: "key" }],
        sort: [],
        filters: [{ columnId: "amount", operator: "gte", value: 1 }],
      },
      initialExpansion: { kind: "collapsed" },
    } as const;
    const expected = createLocalRowModel({ ...options, rows: [] });
    expected.applyTransaction({ add: rows });
    const actual = createLocalRowModel({ ...options, rows });
    const check = () => {
      const snapshot = actual.getState().snapshot;
      const baseline = expected.getState().snapshot;
      const groups = snapshot.range(0, snapshot.visibleRowCount);
      expect.soft(groups).toEqual(baseline.range(0, baseline.visibleRowCount));
      expect(groups.map((group) => snapshot.indexOf(group))).toEqual(
        groups.map((_, i) => i),
      );
    };
    check();
    if (when === "revealed") {
      for (const model of [actual, expected])
        model.applyTransaction({ update: [{ id: 2, changes: { amount: 1 } }] });
      check();
    }
    for (const [offset, key] of later.entries()) {
      const row = { id: rows.length + offset, key, amount: 1 };
      for (const model of [actual, expected])
        model.applyTransaction({ add: [row] });
      check();
    }
  },
);
