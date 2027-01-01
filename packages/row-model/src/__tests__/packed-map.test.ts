import { expect, test } from "vitest";
import { getLocalRowModelSlotInternalsForTesting } from "../create-local-row-model";
import { getGroupIndex } from "../group-index";
import {
  createColumnHelper,
  createLocalRowModel,
  prepareLocalRowModel,
} from "../index";
import type { LocalRowModelInstrumentation } from "../diagnostics";
import { createPackedMap } from "../persistent/packed-map";
import { instrumentPersistentMap } from "../persistent/persistent-map";
import {
  createCandidateOrderStatisticTree,
  instrumentOrderStatisticTree,
  createOrderStatisticTreeFromSortedEntries,
  type OrderStatisticTree,
} from "../persistent/order-statistic-tree";

test("packed buckets match Map across splits, deletes, updates and freezes", () => {
  type Key = string | number;
  const keys = [
    NaN,
    -0,
    0,
    Infinity,
    -Infinity,
    0.5,
    ...Array.from({ length: 2000 }, (_, i) => (i % 3 === 0 ? String(i) : i)),
  ];
  let map = createPackedMap<Key, number | undefined>();
  const oracle = new Map<Key, number | undefined>();
  let seed = 1234;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  for (let round = 0; round < 8; round++) {
    const before = new Map(oracle);
    const draft = map.asTransient();
    for (const key of keys) {
      if (round && random() % 3 === 0) {
        draft.delete(key);
        oracle.delete(key);
      } else {
        const value = random() % 4 ? random() : undefined;
        draft.set(key, value);
        oracle.set(key, value);
      }
    }
    expect(new Map(map.entries())).toEqual(before);
    map = draft.freeze();
    expect(draft.freeze()).toBe(map);
    expect(() => draft.set(0, 2)).toThrow(/frozen/);
    expect(() => draft.delete(0)).toThrow(/frozen/);
    expect(map.size).toBe(oracle.size);
    expect(new Map(map.entries())).toEqual(oracle);
    for (const key of keys) {
      expect(map.has(key)).toBe(oracle.has(key));
      expect(map.get(key)).toBe(oracle.get(key));
    }
  }
});

test("keeps full hash collisions distinct beyond the bucket limit", () => {
  const keys = [
    NaN,
    0,
    "0",
    "",
    "\0",
    ...Array.from({ length: 100 }, (_, i) => "prefix" + i),
  ];
  const draft = createPackedMap<string | number, number | undefined>(
    () => 0xffffffff,
  ).asTransient();
  for (const key of keys) draft.set(key, undefined);
  const source = draft.freeze();
  expect(source.set(NaN, undefined)).toBe(source);
  expect(source.delete("absent")).toBe(source);
  const next = source.set(-0, 1).set("0", 2).delete(NaN);
  expect(next.get(0)).toBe(1);
  expect(next.get("0")).toBe(2);
  expect(next.has(NaN)).toBe(false);
  expect(source.has(NaN)).toBe(true);
  expect(source.get(0)).toBeUndefined();
  let remaining = source;
  for (const key of keys) {
    expect(remaining.has(key)).toBe(true);
    remaining = remaining.delete(key);
  }
  expect(remaining.size).toBe(0);
  expect([...remaining.entries()]).toEqual([]);
});

test("charges once per shared node when an instrumented draft edits a bucket", () => {
  const stats = {
    work: { hamtNodesCopied: 0 },
  } as LocalRowModelInstrumentation;
  const draft = instrumentPersistentMap(
    createPackedMap<number, number>(),
    stats,
  ).asTransient();
  for (let i = 0; i < 32; i++) draft.set(i, i);
  const source = draft.freeze();
  expect(stats.work.hamtNodesCopied).toBe(0);
  const next = source.asTransient();
  next.set(1, 20).delete(2).set(3, 100);
  expect(stats.work.hamtNodesCopied).toBe(1);
  expect(source.get(1)).toBe(1);
  expect(source.get(2)).toBe(2);
});

test("bulk derivation preserves the packed base and supports further edits", () => {
  const tree = createCandidateOrderStatisticTree<number, number, number>(
    {
      getId: (id) => id,
      compare: (a, b) => a - b,
      measure: { empty: 0, fromEntry: () => 1, combine: (a, b) => a + b },
    },
    true,
  );
  const draft = tree.asTransient();
  for (let i = 0; i < 100; i++) draft.insertOrReplace(i);
  const base = draft.freeze();
  const sorted = Array.from({ length: 100 }, (_, i) => i + 1);
  const derived = createOrderStatisticTreeFromSortedEntries(tree, sorted, {
    derivedById: { base, removedIds: new Set([0]), addedEntries: [100] },
  });
  expect(derived.rankOf(100)).toBe(99);
  expect(derived.remove(1).rankOf(2)).toBe(0);
  expect(base.rankOf(0)).toBe(0);
  expect(base.get(100)).toBeUndefined();
});

test("exhausted hashes keep mixed prefixes in one bounded-depth collision path", () => {
  const keys = [
    "ab1",
    "ab2",
    "bb1",
    "",
    "\0",
    "\uffff",
    "ab",
    ...Array.from({ length: 80 }, (_, i) => "prefix" + i),
  ];
  const stats = {
    work: { hamtNodesCopied: 0 },
  } as LocalRowModelInstrumentation;
  const draft = instrumentPersistentMap(
    createPackedMap<string, number>(() => 0),
    stats,
  ).asTransient();
  keys.forEach((key, index) => draft.set(key, index));
  const source = draft.freeze();
  const next = source.asTransient();
  keys.forEach((key, index) => next.set(key, index + 1));
  // Eight 4-bit branches and one terminal, regardless of key lengths.
  expect(stats.work.hamtNodesCopied).toBe(9);
  keys.forEach((key, index) => {
    expect(next.get(key)).toBe(index + 1);
    expect(source.get(key)).toBe(index);
  });
});

test.each([false, true])(
  "group parents pack filtered IDs and preserve snapshots across a split (custom=%s)",
  (custom) => {
    type Row = { id: number | string; team: string; score: number };
    const column = createColumnHelper<Row>();
    const sum = {
      init: () => 0,
      accumulate: (total: number, score: number) => total + score,
      merge: (a: number, b: number) => a + b,
      finalize: (total: number) => total,
    };
    const model = createLocalRowModel({
      rows: Array.from({ length: 32 }, (_, id) => ({
        id,
        team: "blue",
        score: id,
      })),
      columns: [
        column.accessor("team", { type: "text" }),
        column.accessor("score", {
          type: "number",
          aggregate: custom ? sum : "sum",
        }),
      ] as const,
      query: {
        filters: [{ columnId: "score", operator: "gte", value: 1 }],
        rowGroups: [{ columnId: "team" }],
        sort: [],
      },
    });
    const { visible } = getLocalRowModelSlotInternalsForTesting(model).root;
    const { rowParents } = getGroupIndex(visible)!;
    expect(rowParents.size).toBe(32);
    const stats = {
      work: { hamtNodesCopied: 0 },
    } as LocalRowModelInstrumentation;
    instrumentPersistentMap(rowParents, stats).delete(0);

    model.applyTransaction({ add: [{ id: "0", team: "red", score: 1 }] });
    const held = model.getState().snapshot;
    model.applyTransaction({
      update: [{ id: 0, changes: { team: "red" } }],
      remove: ["0"],
    });
    const current = model.getState().snapshot;
    const filtered = { kind: "data", rowId: 0 } as const;
    const passing = { kind: "data", rowId: "0" } as const;
    expect(current.parentGroupOf(filtered)?.value).toBe("red");
    expect(current.parentGroupOf(passing)).toBeUndefined();
    expect(held.parentGroupOf(filtered)?.value).toBe("blue");
    expect(held.parentGroupOf(passing)?.value).toBe("red");
    expect(stats.work.hamtNodesCopied).toBe(1);
    model.dispose();
  },
);

function idCopiesOnRewrite<TId extends string | number, TEntry extends object>(
  tree: OrderStatisticTree<TId, TEntry, number>,
) {
  expect(tree.size).toBe(32);
  const stats = {
    work: { hamtNodesCopied: 0, orderNodesCopied: 0 },
  } as LocalRowModelInstrumentation;
  const draft = instrumentOrderStatisticTree(tree, stats).asTransient();
  for (const entry of tree.entries()) draft.insertOrReplace({ ...entry });
  return stats.work.hamtNodesCopied;
}

test.each(["sync", "cooperative"])(
  "%s grouped startup packs sorted leaf IDs and preserves snapshots across a split",
  async (mode) => {
    type Row = { id: number | string; team: string; score: number };
    const column = createColumnHelper<Row>();
    const options = {
      rows: Array.from({ length: 32 }, (_, id): Row => ({
        id,
        team: "blue",
        score: id,
      })),
      columns: [
        column.accessor("team", { type: "text" }),
        column.accessor("score", { type: "number", aggregate: "sum" }),
      ],
      query: {
        filters: [{ columnId: "score", operator: "gte", value: 0 }],
        rowGroups: [{ columnId: "team" }],
        sort: [{ columnId: "score", direction: "desc" }],
      },
      initialExpansion: { kind: "expanded" },
    } as const;
    const model =
      mode === "sync"
        ? createLocalRowModel(options)
        : await prepareLocalRowModel(options);
    const { visible } = getLocalRowModelSlotInternalsForTesting(model).root;
    const [team] = getGroupIndex(visible)!.roots.entries();
    expect(idCopiesOnRewrite(team!.leaves)).toBe(1);

    model.applyTransaction({ add: [{ id: "0", team: "blue", score: 32 }] });
    const held = model.getState().snapshot;
    model.applyTransaction({
      update: [{ id: 0, changes: { team: "red" } }],
      remove: ["0"],
    });
    const current = model.getState().snapshot;
    const numeric = { kind: "data", rowId: 0 } as const;
    const text = { kind: "data", rowId: "0" } as const;
    const matches = (snapshot: typeof held, id: Row["id"]) => {
      const selection = snapshot.ɵgroupSelection!;
      const slot = selection.slotOf(id);
      return slot !== undefined && selection.matches(slot);
    };
    expect(current.visibleDataRowCount).toBe(32);
    expect(matches(current, 0)).toBe(true);
    expect(matches(current, "0")).toBe(false);
    expect(current.dataIndexOf(numeric)).toBe(31);
    expect(current.parentGroupOf(numeric)?.value).toBe("red");
    expect(current.dataIndexOf(text)).toBe(-1);
    expect(current.parentGroupOf(text)).toBeUndefined();
    expect(held.visibleDataRowCount).toBe(33);
    expect(matches(held, 0)).toBe(true);
    expect(matches(held, "0")).toBe(true);
    expect(held.dataIndexOf(numeric)).toBe(32);
    expect(held.parentGroupOf(numeric)?.value).toBe("blue");
    expect(held.dataIndexOf(text)).toBe(0);
    expect(held.parentGroupOf(text)?.value).toBe("blue");
    model.dispose();
  },
);

test.each([false, true])(
  "packs visible IDs on grouped startup and after applying or clearing Quick Filter (grouped=%s)",
  async (grouped) => {
    type Row = { id: number; team: string };
    const team = createColumnHelper<Row>().accessor("team", { type: "text" });
    const query = {
      filters: [],
      rowGroups: grouped ? [{ columnId: "team" as const }] : [],
      sort: [],
    };
    const model = createLocalRowModel({
      rows: Array.from({ length: 32 }, (_, id) => ({ id, team: "blue" })),
      columns: [team] as const,
      query,
      quickFilter: {
        coverage: "complete",
        generation: 0,
        columns: [{ id: "team", source: "display" }],
      },
    });
    const copies = () => {
      const { visible } = getLocalRowModelSlotInternalsForTesting(model).root;
      const tree = grouped
        ? [...getGroupIndex(visible)!.groups.entries()][0][1].leaves
        : visible.rows;
      return idCopiesOnRewrite(tree);
    };
    if (grouped) expect(copies()).toBe(1);
    else expect(copies()).toBeGreaterThan(1);
    model.ɵquickFilter!.bind(
      {},
      {
        scope: {},
        locale: "en-US",
        columns: [
          { id: "team", accessor: team.accessor, read: (row: Row) => row.team },
        ],
      },
    );
    await model.setQuery({ ...query, quickFilterText: "blue" }).finished;
    expect(copies()).toBe(1);
    await model.setQuery(query).finished;
    expect(copies()).toBe(1);
    model.dispose();
  },
);
