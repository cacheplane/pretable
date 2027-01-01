import { expect, test, vi } from "vitest";
import {
  compileQuery,
  createColumnHelper,
  type PretableGroupId,
} from "../index";
import type { CompiledQuery } from "../compiled-query";
import type { LocalRowModelInstrumentation } from "../diagnostics";
import {
  createGroupIndexBuildDraft,
  getGroupIndex,
  makeGroupId,
  updateGroupIndex,
  visibleRange,
} from "../group-index";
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

test("balanced sibling inserts copy each path once and share frozen leaf counts", () => {
  const columns = [
    column.accessor("team", { type: "number" }),
    column.accessor("score", { type: "number" }),
  ] as const;
  const queryPlan = compileQuery<typeof columns>({
    derivations: columns,
    query: {
      ...query,
      rowGroups: [{ columnId: "team" }, { columnId: "score" }],
    },
  });
  const { records } = buildRowStore({
    rows: [2, 1, 3].map((team) => ({ id: team, team, score: 5 })),
    queryPlan,
    slots: createSlotAllocator(),
    getRowId: (row) => row.id,
  });
  const left = records[1]!.metadata.groupPath;
  const right = records[2]!.metadata.groupPath;
  const instrumentation = {
    work: { groupNodesCopied: 0, hamtNodesCopied: 0, orderNodesCopied: 0 },
  } as LocalRowModelInstrumentation;
  const draft = createGroupIndexBuildDraft<Row, number, typeof columns>({
    queryPlan,
    aggregateFilteredRows: false,
    operation: "set-rows",
    overrides: overrides
      .set(makeGroupId<typeof columns>(left.slice(0, 1)), true)
      .set(makeGroupId<typeof columns>(left), true)
      .set(makeGroupId<typeof columns>(right.slice(0, 1)), false),
    instrumentation,
  });
  for (const record of records) draft.insert(record);
  while (!draft.sealStep()) {
    // Seal one group or edge per step.
  }
  const root = draft.finish();
  draft.release();
  // Three singleton score trees and team insertion paths of lengths 1, 2, 2.
  expect(instrumentation.work.groupNodesCopied).toBe(8);
  expect(root.counts).toEqual({
    collapsed: 5,
    expanded: 7,
    throughDepth: [6, 7],
    data: 3,
    dataCollapsed: 1,
    dataExpanded: 2,
    dataThroughDepth: [1, 2],
  });
  for (const team of root.roots.entries()) {
    const [score] = team.children.entries();
    expect(team.children.measure).toBe(score!.counts);
    expect(Object.isFrozen(team.children.measure)).toBe(true);
    expect(Object.isFrozen(team.children.measure.throughDepth)).toBe(true);
    expect(Object.isFrozen(team.children.measure.dataThroughDepth)).toBe(true);
  }
});

test.each(["sync", "cooperative"])(
  "%s wide groups share empty trees and maps until independent updates",
  (mode) => {
    const columns = [
      column.accessor("team", { type: "number" }),
      column.accessor("market", () => 0, { type: "number" }),
      column.accessor("score", { type: "number" }),
    ] as const;
    const plan = compileQuery<typeof columns>({
      derivations: columns,
      query: {
        ...query,
        rowGroups: [{ columnId: "team" }, { columnId: "market" }],
      },
    });
    const rows = Array.from({ length: 128 }, (_, id) => ({
      id,
      team: id,
      score: 1,
    }));
    const { build, sync } = fixture(rows, plan);
    const finish = () => {
      let step = build.next();
      while (!step.done) step = build.next();
      return step.value.visible;
    };
    const before = getGroupIndex(mode === "sync" ? sync() : finish())!;
    const teams = [...before.rootsByKey.entries()].map(([, team]) => team);
    const markets = teams.map((team) => team.childrenByKey.get("n:0")!);
    expect(teams).toHaveLength(rows.length);
    expect(new Set(markets.map((node) => node.childrenByKey)).size).toBe(1);
    expect(new Set(markets.map((node) => node.children)).size).toBe(1);
    expect(new Set(teams.map((node) => node.children)).size).toBe(1);
    expect(teams[0]!.children).not.toBe(markets[0]!.children);
    expect(
      new Set([...teams, ...markets].map((node) => node.leaves)).size,
    ).toBe(1);

    const additions = buildRowStore({
      rows: [
        { id: 128, team: 0, score: 5 },
        { id: 129, team: 1, score: 6 },
      ],
      queryPlan: plan,
      slots: createSlotAllocator(),
      getRowId: (row) => row.id,
    });
    const after = updateGroupIndex(before, [], additions.records);
    for (const team of [0, 1]) {
      const changed = after.rootsByKey.get(`n:${team}`)!;
      const market = changed.childrenByKey.get("n:0")!;
      expect(changed.children.get(market.groupId)).toBe(market);
      expect(market.leaves.size).toBe(1);
      expect(market.leaves.get(128 + team)).toBeDefined();
    }
    expect(after.rootsByKey.get("n:2")).toBe(before.rootsByKey.get("n:2"));
    expect(teams.every((team) => team.children.size === 0)).toBe(true);
    expect(markets.every((market) => market.leaves.size === 0)).toBe(true);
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

test("wide sibling preparation never publishes intermediate versions of the measured tree", () => {
  const columns = [
    column.accessor("team", { type: "number" }),
    column.accessor("score", { type: "number" }),
  ] as const;
  const plan = compileQuery<typeof columns>({ derivations: columns, query });
  const rows = Array.from({ length: 128 }, (_, id) => ({
    id,
    team: (id * 37) % 128,
    score: 9,
  }));
  const { build, sync } = fixture(rows, plan);
  const expected = getGroupIndex(sync())!;
  const version = vi.spyOn(
    Object.getPrototypeOf(expected.roots).constructor.prototype,
    "insertOrReplace",
  );
  try {
    let result = build.next();
    while (!result.done) result = build.next();
    const actual = getGroupIndex(result.value.visible)!;
    expect(version).not.toHaveBeenCalled();
    expect([...actual.roots.entries()].map((x) => x.groupId)).toEqual(
      [...expected.roots.entries()].map((x) => x.groupId),
    );
    for (const group of actual.roots.entries())
      expect(actual.roots.get(group.groupId)).toBe(group);
  } finally {
    version.mockRestore();
  }
});
