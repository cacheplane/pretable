import {
  GROUP_COLUMN_ID,
  createColumnHelper,
  createLocalRowModel,
  type PretableVisibleRowRef,
} from "@pretable/core";
import { describe, expect, it, vi } from "vitest";

import { ROW_SELECT_COLUMN_ID } from "../constants";
import { createSelectionStatisticsCalculation } from "../selection-statistics/calculate";

type Order = { id: number; code: string; amount: number | null };
const helper = createColumnHelper<Order>();
const columns = [
  helper.accessor("code", { type: "text" }),
  helper.accessor("amount", { type: "number" }),
] as const;

function range(first: number, last: number, from = "amount", to = from) {
  return {
    start: { rowId: first, columnId: from },
    end: { rowId: last, columnId: to },
  };
}

function finish(job: ReturnType<typeof createSelectionStatisticsCalculation>) {
  let result;
  do {
    result = job.step(32);
  } while (result === undefined);
  return result;
}

function orders(
  ranges: ReturnType<typeof range>[],
  amounts: (number | null)[] = [100, 20, 20, 20, null],
) {
  const rows = amounts.map((amount, i) => ({
    id: i + 1,
    code: String(i + 1).padStart(4, "0"),
    amount,
  }));
  const model = createLocalRowModel({ rows, columns });
  try {
    return finish(
      createSelectionStatisticsCalculation({
        snapshot: model.getState().snapshot,
        ranges,
        columns,
        allowedColumns: new Set(["code", "amount"]),
      }),
    );
  } finally {
    model.dispose();
  }
}

function values(
  cells: number,
  numbers: number,
  sum: number,
  average: number,
  min: number,
  max: number,
) {
  return {
    kind: "values",
    columnId: "amount",
    cells,
    numbers,
    sum,
    average,
    min,
    max,
  };
}

describe("Orders selection statistics", () => {
  it("counts a blank toward the extent only", () => {
    expect(orders([range(1, 5)])).toEqual(values(5, 4, 160, 40, 20, 100));
  });
  it("counts overlapping cells once", () => {
    expect(orders([range(1, 3), range(3, 4)])).toEqual(
      values(4, 4, 160, 40, 20, 100),
    );
  });
  it("preserves gaps", () => {
    expect(orders([range(1, 1), range(4, 4)])).toEqual(
      values(2, 2, 120, 60, 20, 100),
    );
  });
  it("calculates a single number alongside a blank", () => {
    expect(orders([range(4, 5)])).toEqual(values(2, 1, 20, 20, 20, 20));
  });
  it("includes a zero in the denominator", () => {
    expect(orders([range(1, 5)], [100, 20, 20, 20, 0])).toEqual(
      values(5, 5, 160, 32, 0, 100),
    );
  });
  it("withholds arithmetic across columns", () => {
    expect(orders([range(1, 5, "code", "amount")])).toEqual({
      kind: "counts",
      cells: 10,
      numbers: 4,
      reason: "multiple-columns",
    });
  });
  it("keeps numeric text as text", () => {
    expect(orders([range(1, 2, "code")])).toEqual({
      kind: "counts",
      cells: 2,
      numbers: 0,
      reason: "no-numbers",
    });
  });
  it("preserves raw signed percentages", () => {
    expect(orders([range(1, 3)], [0, 0.125, -0.125])).toEqual(
      values(3, 3, 0, 0, -0.125, 0.125),
    );
  });
});

type Row = { rank: number };

function input(
  length: number,
  read: (row: Row) => unknown = (row) => row.rank,
) {
  return {
    snapshot: {
      visibleDataRowCount: length,
      dataIndexOf: (ref: PretableVisibleRowRef<number>) =>
        ref.kind === "data" ? ref.rowId : -1,
      dataRowAt: (rank: number) => ({
        kind: "data" as const,
        rowId: rank,
        row: { rank },
        depth: 0,
        sourceIndex: rank,
      }),
    },
    columns: [{ id: "amount", type: "number" as const, accessor: read }],
    ranges: [range(0, length - 1)],
    allowedColumns: new Set(["amount"]),
  };
}

describe("selection extent and access", () => {
  it("handles a single authorized cell without reading it", () => {
    const read = vi.fn();
    const args = input(1, read);
    const ranges = [range(0, 0), range(0, 0)];
    expect(
      finish(createSelectionStatisticsCalculation({ ...args, ranges })),
    ).toEqual({ kind: "single" });
    expect(read).not.toHaveBeenCalled();
    expect(
      finish(
        createSelectionStatisticsCalculation({
          ...args,
          allowedColumns: new Set(),
        }),
      ),
    ).toEqual({ kind: "unavailable" });
  });

  it("checks every covered column before reading any value", () => {
    const read = vi.fn();
    const args = input(3, read);
    const columns = [
      ...args.columns,
      { id: "private", type: "text" as const, accessor: read },
      { id: "other", type: "number" as const, accessor: read },
    ];
    const result = finish(
      createSelectionStatisticsCalculation({
        ...args,
        columns,
        allowedColumns: new Set(["amount", "other"]),
        ranges: [range(0, 1), range(2, 2, "other", "amount")],
      }),
    );
    expect(result).toEqual({ kind: "unavailable" });
    expect(read).not.toHaveBeenCalled();
  });

  it("resolves synthetic boundaries before excluding them, even without a checkbox", () => {
    const args = input(3);
    for (const checkbox of [[], [{ id: ROW_SELECT_COLUMN_ID }]]) {
      const columns = [...checkbox, { id: GROUP_COLUMN_ID }, ...args.columns];
      const run = (...ranges: ReturnType<typeof range>[]) =>
        finish(
          createSelectionStatisticsCalculation({
            ...args,
            columns,
            ranges,
          }),
        );
      expect(run()).toEqual({ kind: "idle" });
      expect(run(range(0, 2, GROUP_COLUMN_ID))).toEqual({ kind: "idle" });
      expect(run(range(0, 2, ROW_SELECT_COLUMN_ID))).toEqual({ kind: "idle" });
      expect(run(range(2, 0, "amount", ROW_SELECT_COLUMN_ID))).toEqual(
        values(3, 3, 3, 1, 0, 2),
      );
      expect(run(range(2, 1, GROUP_COLUMN_ID, "amount"))).toEqual(
        values(2, 2, 3, 1.5, 1, 2),
      );
    }
  });

  it("skips group headers and collapsed descendants inside a range", () => {
    const model = createLocalRowModel({
      rows: [
        { id: 3, code: "A", amount: 20 },
        { id: 1, code: "B", amount: 100 },
        { id: 2, code: "C", amount: 10 },
      ],
      columns,
      initialExpansion: { kind: "expanded" },
      query: { filters: [], sort: [], rowGroups: [{ columnId: "code" }] },
    });
    try {
      const group = model
        .getState()
        .snapshot.parentGroupOf({ kind: "data", rowId: 1 });
      model.setGroupExpanded(group!.groupId, false);
      const run = (end: number) =>
        finish(
          createSelectionStatisticsCalculation({
            snapshot: model.getState().snapshot,
            columns: [{ id: GROUP_COLUMN_ID }, columns[1]],
            allowedColumns: new Set(["amount"]),
            ranges: [range(3, end, ROW_SELECT_COLUMN_ID, "amount")],
          }),
        );
      expect(run(2)).toEqual(values(2, 2, 30, 15, 10, 20));
      expect(run(1)).toEqual({ kind: "unavailable" });
    } finally {
      model.dispose();
    }
  });

  it("withholds the entire answer before reading a selection with a missing numeric reader", () => {
    const read = vi.fn();
    const args = input(2, read);
    const result = finish(
      createSelectionStatisticsCalculation({
        ...args,
        columns: [...args.columns, { id: "other", type: "number" }],
        allowedColumns: new Set(["amount", "other"]),
        ranges: [range(0, 1, "amount", "other")],
      }),
    );
    expect(result).toEqual({ kind: "unavailable" });
    expect(read).not.toHaveBeenCalled();
  });

  it("rejects any missing endpoint before scanning even a known range", () => {
    const read = vi.fn();
    const args = input(3, read);
    for (const missing of [
      range(-1, 1),
      range(1, 3),
      range(0, 1, "hidden"),
      range(0, 1, GROUP_COLUMN_ID),
    ]) {
      expect(
        finish(
          createSelectionStatisticsCalculation({
            ...args,
            ranges: [...args.ranges, missing],
          }),
        ),
      ).toEqual({ kind: "unavailable" });
    }
    expect(read).not.toHaveBeenCalled();
  });

  it("reads numeric data in visible order, preserving compensation across slices", () => {
    const rows = [1e16, 1, -1e16];
    const read = vi.fn(({ rank }: Row) => rows[rank]);
    const args = input(3, read);
    const job = createSelectionStatisticsCalculation({
      ...args,
      columns: [{ id: "amount", type: "number", value: read }],
      ranges: [range(2, 2), range(1, 0), range(1, 1)],
      snapshot: {
        ...args.snapshot,
        dataIndexOf: (ref) => (ref.kind === "data" ? 2 - ref.rowId : -1),
      },
    });
    let result;
    while (result === undefined) result = job.step(1);
    expect(result).toEqual(values(3, 3, 1, 1 / 3, -1e16, 1e16));
    expect(read.mock.calls.map(([row]) => row.rank)).toEqual([0, 1, 2]);
  });

  it("ignores non-numbers, blanks and non-finite values, and normalizes negative zero", () => {
    const ignored = [
      null,
      undefined,
      "",
      "2",
      new Date(),
      true,
      1n,
      NaN,
      Infinity,
      -Infinity,
    ];
    const run = (items: unknown[]) =>
      finish(
        createSelectionStatisticsCalculation(
          input(items.length, (row) => items[row.rank]),
        ),
      );
    expect(run(ignored)).toEqual({
      kind: "counts",
      reason: "no-numbers",
      numbers: 0,
      cells: ignored.length,
    });
    expect(run([...ignored, -0])).toEqual(
      values(ignored.length + 1, 1, 0, 0, 0, 0),
    );
  });

  it("preserves counts after overflow", () => {
    const items = [Number.MAX_VALUE, Number.MAX_VALUE, null, 2];
    expect(
      finish(
        createSelectionStatisticsCalculation(
          input(items.length, (row) => items[row.rank]),
        ),
      ),
    ).toEqual({
      kind: "counts",
      cells: 4,
      numbers: 3,
      reason: "overflow",
    });
  });

  it("discards partial answers and stops at the first failure", () => {
    const read = vi.fn(({ rank }: Row) => {
      if (rank === 1) throw new Error("private");
      return rank;
    });
    const args = input(3, read);
    const job = createSelectionStatisticsCalculation(args);
    expect(finish(job)).toEqual({ kind: "unavailable" });
    expect(job.step(1)).toEqual({ kind: "unavailable" });
    expect(read).toHaveBeenCalledTimes(2);
    expect(
      finish(
        createSelectionStatisticsCalculation({
          ...args,
          snapshot: { ...args.snapshot, dataRowAt: () => undefined },
        }),
      ),
    ).toEqual({ kind: "unavailable" });
  });

  it("bounds preparation and reads, and allows cancellation during either phase", () => {
    const read = vi.fn(({ rank }: Row) => rank);
    const args = input(1000, read);
    const locate = vi.fn(args.snapshot.dataIndexOf);
    const preparing = createSelectionStatisticsCalculation({
      ...args,
      snapshot: { ...args.snapshot, dataIndexOf: locate },
      ranges: Array.from({ length: 1000 }, (_, i) => range(999 - i, 999)),
    });
    expect(locate).not.toHaveBeenCalled();
    expect(preparing.step(16)).toBeUndefined();
    expect(locate.mock.calls.length).toBeGreaterThan(0);
    expect(locate.mock.calls.length).toBeLessThanOrEqual(32);
    const before = locate.mock.calls.length;
    preparing.cancel();
    expect(preparing.step(10000)).toBeUndefined();
    expect(locate).toHaveBeenCalledTimes(before);
    expect(read).not.toHaveBeenCalled();
    const scanning = createSelectionStatisticsCalculation(args);
    expect(scanning.step(32)).toBeUndefined();
    const calls = read.mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    expect(calls).toBeLessThanOrEqual(32);
    scanning.cancel();
    expect(scanning.step(10000)).toBeUndefined();
    expect(read).toHaveBeenCalledTimes(calls);
  });
});

it("matches an independent cell set for random rectangles in visual order", () => {
  let seed = 401;
  const random = (n: number) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  };
  const ids = [
    ROW_SELECT_COLUMN_ID,
    GROUP_COLUMN_ID,
    "right",
    "text",
    "left",
    "middle",
  ];
  for (let trial = 0; trial < 200; trial++) {
    const reads: string[] = [];
    const columns = ids.slice(1).map((id) => ({
      id,
      type: id === "text" ? ("text" as const) : ("number" as const),
      accessor: ({ rank }: Row) => {
        reads.push(id + rank);
        return rank % 3;
      },
    }));
    const cells = new Map<string, string>();
    const ranges = Array.from({ length: random(12) }, () => {
      const start = random(11);
      const end = random(11);
      const left = random(ids.length);
      const right = random(ids.length);
      for (let row = Math.min(start, end); row <= Math.max(start, end); row++) {
        for (let c = Math.min(left, right); c <= Math.max(left, right); c++) {
          if (c >= 2) cells.set(ids[c] + row, ids[c]);
        }
      }
      return range(start, end, ids[left], ids[right]);
    });
    const answer = finish(
      createSelectionStatisticsCalculation({
        ...input(11),
        columns,
        ranges,
        allowedColumns: new Set(ids.slice(2)),
      }),
    );
    const numericCells = [...cells.keys()].filter(
      (key) => cells.get(key) !== "text",
    );
    expect(reads.sort()).toEqual(cells.size > 1 ? numericCells.sort() : []);
    if (cells.size <= 1) {
      expect(answer).toEqual({ kind: cells.size === 0 ? "idle" : "single" });
    } else {
      const mixed = new Set(cells.values()).size > 1;
      const counts = { cells: cells.size, numbers: numericCells.length };
      if (mixed || !numericCells.length) {
        expect(answer).toEqual({
          kind: "counts",
          ...counts,
          reason: mixed ? "multiple-columns" : "no-numbers",
        });
      } else {
        const numbers = numericCells.map(
          (key) => Number(key.slice(cells.get(key)!.length)) % 3,
        );
        const sum = numbers.reduce((a, b) => a + b);
        expect(answer).toEqual({
          kind: "values",
          ...counts,
          columnId: cells.get(numericCells[0]),
          sum,
          average: sum / numbers.length,
          min: Math.min(...numbers),
          max: Math.max(...numbers),
        });
      }
    }
  }
});
