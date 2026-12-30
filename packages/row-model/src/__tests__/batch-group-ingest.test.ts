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
