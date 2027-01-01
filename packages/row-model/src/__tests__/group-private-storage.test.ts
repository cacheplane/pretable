import { expect, test } from "vitest";
import { createScalarAggregateCell } from "../persistent/aggregate-tree";
import { createOrderStatisticTree } from "../persistent/order-statistic-tree";
import { createPackedMap } from "../persistent/packed-map";
import {
  createPersistentMap,
  type PersistentMap,
} from "../persistent/persistent-map";
import type { TransientMap } from "../persistent/transient";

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

test.each([
  ["map", createPersistentMap<string, number>],
  ["packed map", createPackedMap<string, number>],
] as const)(
  "%s drafts and versions isolate sibling edits across private storage shards",
  (_, createMap) => {
    const base = createMap().set("key", 0);
    const { old, latest } = publishAcrossShards((value) =>
      base.asTransient().set("key", value),
    );
    expect([base.get("key"), old.get("key"), latest.get("key")]).toEqual([
      0, 1, 2049,
    ]);
  },
);

test("packed map hashing never receives private state during edits, splits or reads", () => {
  const receivers = new Set<unknown>();
  const draft = createPackedMap<number, number>(function (this: unknown, key) {
    receivers.add(this);
    return key;
  }).asTransient();
  for (let key = 0; key <= 32; key++) draft.set(key, key);
  draft.delete(0);
  expect(draft.has(0)).toBe(false);
  const map = draft.freeze();
  expect(map.get(32)).toBe(32);
  expect(map.set(32, 32)).toBe(map);
  expect(map.delete(0)).toBe(map);
  expect(receivers.size).toBe(3);
  expect(receivers.has(draft)).toBe(true);
  expect(receivers.has(map)).toBe(true);
  expect(receivers.has(undefined)).toBe(true);
});

test("freezing a packed draft while hashing a key cancels the edit", () => {
  let snapshot: PersistentMap<number, number> | undefined;
  let calls = 0;
  const draft = createPackedMap<number, number>(function (
    this: TransientMap<number, number>,
    key,
  ) {
    calls++;
    if (key === 2) snapshot = this.freeze();
    return key;
  }).asTransient();
  draft.set(1, 1);
  expect.soft(() => draft.set(2, 2)).toThrow(/frozen/);
  expect(() => draft.delete(1)).toThrow(/frozen/);
  expect(calls).toBe(2);
  const frozen = draft.freeze();
  expect(frozen).toBe(snapshot);
  expect(frozen.size).toBe(1);
  expect([...frozen.entries()]).toEqual([[1, 1]]);
});

test("freezing a packed draft while rehashing a bucket preserves the parent branch", () => {
  let snapshot: PersistentMap<number, number> | undefined;
  let armed = false;
  const draft = createPackedMap<number, number>((key) => {
    if (armed && key === 0) snapshot = draft.freeze();
    return key;
  }).asTransient();
  // Split the root, leaving a full child at index zero.
  for (let i = 0; i < 32; i++) draft.set(i * 16, i);
  draft.set(1, 1);
  const before = [...draft.entries()];
  armed = true;
  expect.soft(() => draft.set(512, 32)).toThrow(/frozen/);
  expect(() => draft.set(1, 2)).toThrow(/frozen/);
  const frozen = draft.freeze();
  expect(frozen).toBe(snapshot);
  expect(frozen.size).toBe(before.length);
  expect([...frozen.entries()]).toEqual(before);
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
