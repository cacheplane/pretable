import { expect, test } from "vitest";
import { createScalarAggregateCell } from "../persistent/aggregate-tree";
import { createOrderStatisticTree } from "../persistent/order-statistic-tree";
import { createPersistentMap } from "../persistent/persistent-map";

type Sized = { readonly size: number };

function expectPrivateShards(first: Sized, last: Sized) {
  for (const instance of [first, last]) {
    expect(Reflect.ownKeys(instance)).toEqual([]);
    const forged = Object.create(Object.getPrototypeOf(instance)) as Sized;
    expect(() => forged.size).toThrow(TypeError);
  }
  const prototypes = new Set([first, last].map(Object.getPrototypeOf));
  expect.soft(prototypes.size).toBe(2);
}

function publishAcrossShards<Snapshot extends Sized>(
  edit: (value: number) => Sized & { freeze(): Snapshot },
) {
  const first = edit(1);
  const old = first.freeze();
  // Crossing a full shard works regardless of how many slots were already used.
  for (let i = 2; i <= 2048; i++) edit(i).freeze();
  const last = edit(2049);
  const latest = last.freeze();
  expect(first.freeze()).toBe(old);
  expectPrivateShards(first, last);
  expectPrivateShards(old, latest);
  return { old, latest };
}

test("map drafts and versions isolate sibling edits across private storage shards", () => {
  const base = createPersistentMap<string, number>().set("key", 0);
  const { old, latest } = publishAcrossShards((value) =>
    base.asTransient().set("key", value),
  );
  expect([base.get("key"), old.get("key"), latest.get("key")]).toEqual([
    0, 1, 2049,
  ]);
});

test("tree drafts and versions preserve measures across private storage shards", () => {
  const base = createOrderStatisticTree<number, number, number>({
    getId: (entry) => entry,
    compare: (a, b) => a - b,
    measure: {
      empty: 0,
      fromEntry: (entry) => entry,
      combine: (a, b) => a + b,
    },
  }).insertOrReplace(10_000);
  const { old, latest } = publishAcrossShards((entry) =>
    base.asTransient().insertOrReplace(entry),
  );
  expect([base.measure, old.measure, latest.measure]).toEqual([
    10_000, 10_001, 12_049,
  ]);
  expect(old.get(1)).toBe(1);
  expect(latest.get(1)).toBeUndefined();
});

test("scalar drafts and versions preserve sums across private storage shards", () => {
  const leaf = (value: number) => ({
    id: value,
    row: {},
    value,
    dependency: 0,
  });
  const base = createScalarAggregateCell({
    columnId: "n",
    aggregator: "sum",
  }).insertOrReplace(leaf(10_000));
  const { old, latest } = publishAcrossShards((value) =>
    base.asTransient().insertOrReplace(leaf(value)),
  );
  expect([base.finalize(), old.finalize(), latest.finalize()]).toEqual([
    10_000, 10_001, 12_049,
  ]);
});
