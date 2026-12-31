import { expect, test, vi } from "vitest";
import {
  compileQuery,
  createColumnHelper,
  type PretableGroupId,
} from "../index";
import type { CompiledQuery } from "../compiled-query";
import { getGroupIndex, visibleRange } from "../group-index";
import { EMPTY_MEMBERSHIP } from "../membership-bitset";
import { createPersistentMap } from "../persistent/persistent-map";
import { buildRowStore } from "../row-store";
import { createSlotAllocator } from "../slot-allocator";
import {
  buildInitialVisibleIndexCooperatively,
  createVisibleIndex,
  membershipFromFlatTree,
} from "../visible-index";

interface Row {
  id: number;
  team: number;
  score: number;
}

const column = createColumnHelper<Row>();
const query = {
  rowGroups: [{ columnId: "team" }],
  sort: [{ columnId: "score", direction: "desc" }],
  filters: [{ columnId: "score", operator: "gte", value: 4 }],
} as const;
const overrides = createPersistentMap<PretableGroupId, boolean>();

function fixture<TColumns>(
  rows: readonly Row[],
  queryPlan: CompiledQuery<TColumns>,
  aggregateFilteredRows = false,
) {
  const slots = createSlotAllocator();
  const store = buildRowStore({
    rows,
    queryPlan,
    slots,
    getRowId: (row) => row.id,
  });
  return {
    build: buildInitialVisibleIndexCooperatively(
      store.recordsBySlot,
      slots.capacity,
      queryPlan,
      aggregateFilteredRows,
      overrides,
    ),
    sync: () =>
      createVisibleIndex(
        store.records,
        queryPlan,
        aggregateFilteredRows,
        overrides,
        { initialBuild: true },
      ),
  };
}

test.each([0, 65])(
  "flat startup indexes and sets membership for %i slots",
  (count) => {
    const rows = Array.from({ length: count }, (_, id) => ({
      id,
      team: 0,
      score: id % 11,
    }));
    const columns = [column.accessor("score", { type: "number" })] as const;
    const plan = compileQuery<typeof columns>({
      derivations: columns,
      query: { ...query, rowGroups: [] },
    });
    const { build, sync } = fixture(rows, plan);
    expect(build.next().value).toBe("indexing");
    for (let i = 0; i < count; i++) expect(build.next().value).toBe("indexing");
    expect(build.next().value).toBe("finalizing");
    const result = build.next();
    if (!result.done) throw new Error("Expected a finished index");
    const expected = sync();
    expect([...result.value.visible.rows.entries()]).toEqual([
      ...expected.rows.entries(),
    ]);
    expect(result.value.visibleSlots).toEqual(
      membershipFromFlatTree(expected.rows, count),
    );
  },
);

test.each([false, true])(
  "grouped startup seals one unit at a time (all=%s)",
  (all) => {
    const width = 128;
    const rows = Array.from({ length: 2 * width }, (_, id) => ({
      id,
      team: id % width,
      score: id < width ? 1 : 5,
    }));
    const compare = vi.fn((a: number, b: number) => a - b);
    const columns = [
      column.accessor("team", { type: "number", compare }),
      column.accessor("score", { type: "number", aggregate: "min" }),
    ] as const;
    const plan = compileQuery<typeof columns>({ derivations: columns, query });
    const { build, sync } = fixture(rows, plan, all);
    expect(build.next().value).toBe("indexing");
    for (let i = 0; i < rows.length; i++) {
      expect(build.next().value).toBe("indexing");
    }
    expect(build.next().value).toBe("finalizing");
    expect(compare).not.toHaveBeenCalled();
    const comparisons: number[] = [];
    let step = build.next();
    while (!step.done) {
      expect(step.value).toBe("finalizing");
      comparisons.push(compare.mock.calls.length);
      compare.mockClear();
      step = build.next();
    }
    // Seal a min measure per included row, a node and edge per team, then the root.
    expect(comparisons).toHaveLength((all ? 4 : 3) * width + 1);
    expect(comparisons.filter(Boolean)).toHaveLength(width - 1);
    expect(Math.max(...comparisons)).toBeLessThanOrEqual(2 * Math.log2(width));
    expect(step.value.visibleSlots).toBe(EMPTY_MEMBERSHIP);
    const actual = getGroupIndex(step.value.visible)!;
    const expected = getGroupIndex(sync())!;
    for (const kind of ["expanded", "collapsed"] as const) {
      expect(visibleRange(actual, { kind }, 0, Infinity)).toEqual(
        visibleRange(expected, { kind }, 0, Infinity),
      );
    }
  },
);

test("custom startup finalizes child then parent on each indexing step", () => {
  const values: number[] = [];
  const columns = [
    column.accessor("market", () => 0, { type: "number" }),
    column.accessor("team", { type: "number" }),
    column.accessor("score", {
      type: "number",
      aggregate: {
        init: () => 0,
        accumulate: (a: number, b: number) => a + b,
        merge: (a: number, b: number) => a + b,
        finalize: (value: number) => {
          values.push(value);
          return value;
        },
      },
    }),
  ] as const;
  const plan = compileQuery<typeof columns>({
    derivations: columns,
    query: {
      ...query,
      rowGroups: [{ columnId: "market" }, { columnId: "team" }],
    },
  });
  const { build, sync } = fixture(
    [
      { id: 3, team: 1, score: 4 },
      { id: 2, team: 0, score: 8 },
      { id: 1, team: 0, score: 5 },
    ],
    plan,
  );
  sync();
  const expected = values.splice(0);
  expect(build.next().value).toBe("indexing");
  expect(values).toEqual([]);
  for (let i = 1; i <= 3; i++) {
    expect(build.next().value).toBe("indexing");
    expect(values).toEqual(expected.slice(0, i * 2));
  }
  expect(build.next().value).toBe("finalizing");
  expect(build.next().done).toBe(true);
  expect(values).toEqual([4, 4, 8, 12, 13, 17]);
});
