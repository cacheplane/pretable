import { describe, expect, it } from "vitest";
import { SparseIndex } from "../sparse-index";

describe("SparseIndex", () => {
  it("represents 60,020 slots with two descriptors and no payload", () => {
    const index = new SparseIndex(20);
    index.resolve({
      id: "region",
      parent: null,
      ordinal: 3,
      childCount: 10000,
    });
    index.resolve({
      id: "customer",
      parent: "region",
      ordinal: 9000,
      childCount: 50000,
    });
    index.setExpanded("customer", true);
    expect(index.rowCount).toBe(20);
    index.setExpanded("region", true);
    expect(index.rowCount).toBe(60020);
    expect(index.at(59004)).toEqual({ parent: "customer", ordinal: 49999 });
    expect(index.rank("region", 9999)).toBe(60003);
    for (let n = 0; n < 20; n++) {
      index.setExpanded("region", false);
      expect(index.rowCount).toBe(20);
      expect(index.rank("customer", 0)).toBeUndefined();
      index.setExpanded("region", true);
      expect(index.rowCount).toBe(60020);
    }
    expect(index.allocatedNodes).toBe(3);
  });
  it("keeps allocation independent of logical leaf count and handles far flat seeks", () => {
    for (const count of [1000000, 100000000]) {
      const index = new SparseIndex(count);
      expect(index.at(count - 1)).toEqual({ parent: null, ordinal: count - 1 });
      expect(index.rank(null, count - 1)).toBe(count - 1);
      expect(index.allocatedNodes).toBe(1);
      expect(index.at(count)).toBeUndefined();
    }
  });
  it("bounds pending intent, topology and depth with atomic refusal", () => {
    const index = new SparseIndex(3, {
      maxNodes: 3,
      maxDepth: 2,
      maxExpanded: 2,
    });
    index.setExpanded("child", true);
    index.setExpanded("parent", true);
    expect(index.rowCount).toBe(3);
    index.resolve({ id: "parent", parent: null, ordinal: 0, childCount: 4 });
    index.resolve({ id: "child", parent: "parent", ordinal: 1, childCount: 5 });
    expect(index.rowCount).toBe(12);
    expect(() =>
      index.resolve({ id: "deep", parent: "child", ordinal: 0, childCount: 1 }),
    ).toThrow();
    expect(() => index.setExpanded("third", true)).toThrow();
    expect(() =>
      index.resolve({ id: "parent", parent: null, ordinal: 0, childCount: 1 }),
    ).toThrow();
    expect(index.rowCount).toBe(12);
    expect(index.allocatedNodes).toBe(3);
  });
  it("rejects unsafe counts and expanded extent overflow atomically", () => {
    expect(() => new SparseIndex(Number.MAX_SAFE_INTEGER + 1)).toThrow();
    const index = new SparseIndex(Number.MAX_SAFE_INTEGER);
    index.resolve({ id: "group", parent: null, ordinal: 0, childCount: 1 });
    expect(() => index.setExpanded("group", true)).toThrow();
    expect(index.rowCount).toBe(Number.MAX_SAFE_INTEGER);
  });
  it("matches an independent eager oracle through seeded changes across disjoint branches", () => {
    const index = new SparseIndex(5);
    const groups = Array.from({ length: 5 }, (_, ordinal) => ({
      id: `g${ordinal}`,
      parent: null,
      ordinal,
      childCount: 4,
    }));
    const children = groups.flatMap((g) =>
      Array.from({ length: 4 }, (_, ordinal) => ({
        id: `${g.id}/${ordinal}`,
        parent: g.id,
        ordinal,
        childCount: 3,
      })),
    );
    const all = [...groups, ...children];
    all.forEach((g) => index.resolve(g));
    const open = new Set<string>();
    let seed = 812;
    for (let step = 0; step < 180; step++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const g = all[seed % all.length]!;
      if (open.has(g.id)) open.delete(g.id);
      else open.add(g.id);
      index.setExpanded(g.id, open.has(g.id));
      const eager: { parent: string | null; ordinal: number }[] = [];
      const visit = (parent: string | null, count: number) => {
        for (let ordinal = 0; ordinal < count; ordinal++) {
          eager.push({ parent, ordinal });
          const group = all.find(
            (g) => g.parent === parent && g.ordinal === ordinal,
          );
          if (group && open.has(group.id)) visit(group.id, group.childCount);
        }
      };
      visit(null, 5);
      expect(index.rowCount).toBe(eager.length);
      eager.forEach((address, rank) => {
        expect(index.at(rank)).toEqual(address);
        expect(index.rank(address.parent, address.ordinal)).toBe(rank);
      });
    }
  });
});

it("accepts refetched descriptors but refuses contradictory identities atomically", () => {
  const index = new SparseIndex(20);
  const group = { id: "g", parent: null, ordinal: 1, childCount: 3 };
  index.resolve(group);
  index.setExpanded("g", true);
  index.resolve({ ...group });
  expect(() => index.resolve({ ...group, ordinal: 2 })).toThrow();
  expect(() => index.resolve({ ...group, childCount: 4 })).toThrow();
  expect(index.rank("g", 0)).toBe(2);
  expect(index.rowCount).toBe(23);
});

it("enforces depth independently of topology cap and rejects unresolved ancestry", () => {
  const index = new SparseIndex(1, { maxNodes: 100, maxDepth: 1 });
  index.resolve({ id: "a", parent: null, ordinal: 0, childCount: 1 });
  expect(() =>
    index.resolve({ id: "b", parent: "a", ordinal: 0, childCount: 1 }),
  ).toThrow("Depth cap");
  expect(() =>
    index.resolve({ id: "c", parent: "missing", ordinal: 0, childCount: 1 }),
  ).toThrow("ancestor");
  expect(index.allocatedNodes).toBe(2);
  expect(index.rowCount).toBe(1);
});

it("keeps required expanded topology and intent after bounded store eviction", async () => {
  const { RemoteCache } = await import("../cache");
  const cache = new RemoteCache({ stores: 1 });
  cache.openScope(1);
  const index = new SparseIndex(10);
  const group = Object.freeze({
    id: "region",
    parent: null,
    ordinal: 1,
    childCount: 1000000,
  });
  index.resolve(group);
  index.setExpanded(group.id, true);
  const first = cache.prepare({
    records: [
      {
        scope: 1,
        key: "topology:region",
        kind: "topology",
        value: group,
        metadataBytes: 64,
      },
      { scope: 1, key: "expansion:region", kind: "expansion", value: true },
      {
        scope: 1,
        key: "store:region",
        kind: "store",
        value: { route: "region" },
        metadataBytes: 32,
      },
    ],
  });
  if (!first.ok) throw new Error(first.reason);
  expect(cache.commit(first.plan)).toBe(true);
  const next = cache.prepare({
    records: [{ scope: 1, key: "store:other", kind: "store", value: {} }],
  });
  if (!next.ok) throw new Error(next.reason);
  expect(cache.commit(next.plan)).toBe(true);
  expect(next.plan.evictions.map((entry) => entry.kind)).toEqual(["store"]);
  expect(cache.get(1, "topology:region")).toBe(group);
  expect(cache.get(1, "expansion:region")).toBe(true);
  expect(index.rank("region", 999999)).toBe(1000001);
  expect(index.at(1000001)).toEqual({ parent: "region", ordinal: 999999 });
  expect(index.allocatedNodes).toBe(2);
});

it("publishes a batch of descriptors and expansions atomically without per-node rebuilds", () => {
  const index = new SparseIndex(1000);
  expect(index.resolveBatch).toBeTypeOf("function");
  const groups = Array.from({ length: 1000 }, (_, ordinal) => ({
    id: String(ordinal),
    parent: null,
    ordinal,
    childCount: 10,
  }));
  index.resolveBatch(
    groups,
    groups.map((group) => group.id),
  );
  expect(index.preparationWork).toBe(1000);
  expect(index.rowCount).toBe(11000);
  expect(index.at(10999)).toEqual({ parent: "999", ordinal: 9 });
  expect(index.rank("999", 9)).toBe(10999);
  expect(() =>
    index.resolveBatch(
      [{ id: "invalid", parent: "absent", ordinal: 0, childCount: 1 }],
      [],
    ),
  ).toThrow();
  expect(index.rowCount).toBe(11000);
  expect(index.allocatedNodes).toBe(1001);
});

it("visits only affected descriptors when toggling among 5000 accepted groups", () => {
  const index = new SparseIndex(5000);
  index.resolveBatch(
    Array.from({ length: 5000 }, (_, ordinal) => ({
      id: String(ordinal),
      parent: null,
      ordinal,
      childCount: 3,
    })),
  );
  const before = index.preparationWork;
  index.setExpanded("2500", true);
  expect(index.at(2503)).toEqual({ parent: "2500", ordinal: 2 });
  expect(index.rank(null, 2501)).toBe(2504);
  index.setExpanded("2500", false);
  expect(index.rowCount).toBe(5000);
  expect(index.preparationWork - before).toBe(2);
});

it("matches rebuilt ranks and spans through hidden changes and sibling insertions and removals", () => {
  const groups = [
    { id: "last", parent: null, ordinal: 6, childCount: 2 },
    { id: "first", parent: null, ordinal: 0, childCount: 3 },
    { id: "middle", parent: null, ordinal: 3, childCount: 4 },
    { id: "empty", parent: null, ordinal: 1, childCount: 0 },
    { id: "child", parent: "middle", ordinal: 2, childCount: 5 },
    { id: "deep", parent: "child", ordinal: 1, childCount: 2 },
  ];
  let index = new SparseIndex(7);
  index.resolveBatch(groups);
  const open = new Set<string>();
  const versions = [];
  for (const id of [
    "last",
    "first",
    "middle",
    "empty",
    "child",
    "deep",
    "middle",
    "deep",
    "middle",
    "first",
    "last",
    "empty",
    "child",
    "middle",
  ]) {
    if (!open.delete(id)) open.add(id);
    index = index.withExpansion(id, open.has(id));
    const rebuilt = new SparseIndex(7);
    rebuilt.resolveBatch(groups, open);
    versions.push({ index, rebuilt });
  }
  for (const { index, rebuilt } of versions) {
    expect(index.rowCount).toBe(rebuilt.rowCount);
    for (let rank = 0; rank <= rebuilt.rowCount; rank++) {
      expect(index.at(rank)).toEqual(rebuilt.at(rank));
      expect(index.spanAt(rank)).toEqual(rebuilt.spanAt(rank));
    }
    for (const { id, childCount } of [{ id: null, childCount: 7 }, ...groups])
      for (let ordinal = 0; ordinal < childCount; ordinal++)
        expect(index.rank(id, ordinal)).toBe(rebuilt.rank(id, ordinal));
  }
});

it("isolates pending intent and later mutable operations across versions", () => {
  const original = new SparseIndex(2, { maxExpanded: 1 });
  const pending = original.withExpansion("later", true);
  const group = { id: "later", parent: null, ordinal: 0, childCount: 1 };
  original.resolve(group);
  expect(pending.allocatedNodes).toBe(1);
  expect(() => pending.withExpansion("other", true)).toThrow("Expansion cap");
  pending.resolve(group);
  expect(pending.rowCount).toBe(3);
  expect(original.rowCount).toBe(2);
  const collapsed = pending.withExpansion("later", false);
  pending.setExpanded("later", false);
  collapsed.setExpanded("later", true);
  expect(pending.rowCount).toBe(2);
  expect(collapsed.rowCount).toBe(3);
});

it("refuses overflow in a hidden expanded ancestor without changing earlier geometry", () => {
  const index = new SparseIndex(1);
  index.resolveBatch(
    [
      {
        id: "hidden",
        parent: null,
        ordinal: 0,
        childCount: Number.MAX_SAFE_INTEGER - 1,
      },
      { id: "child", parent: "hidden", ordinal: 0, childCount: 1 },
      { id: "deep", parent: "child", ordinal: 0, childCount: 1 },
    ],
    ["child"],
  );
  expect(() => index.withExpansion("deep", true)).toThrow(RangeError);
  expect(() => index.withExpansion("hidden", true)).toThrow(RangeError);
  expect(index.rowCount).toBe(1);
  const visible = index
    .withExpansion("child", false)
    .withExpansion("hidden", true);
  expect(visible.rowCount).toBe(Number.MAX_SAFE_INTEGER);
  expect(visible.at(2)).toEqual({ parent: "hidden", ordinal: 1 });
});

it("keeps exact offsets after a large preceding expansion", () => {
  const groups = [
    { id: "a", parent: null, ordinal: 0, childCount: 2 ** 52 },
    { id: "b", parent: null, ordinal: 1, childCount: 1 },
  ];
  const rebuilt = new SparseIndex(4);
  rebuilt.resolveBatch(groups, ["a", "b"]);
  const expected = 2 ** 52 + 3;
  function check(index: SparseIndex) {
    expect(index.rank(null, 2)).toBe(expected);
    expect(index.at(expected)).toEqual({ parent: null, ordinal: 2 });
    expect(index.spanAt(expected)).toEqual({
      parent: null,
      ordinal: 2,
      end: expected + 2,
    });
  }
  check(rebuilt);
  check(rebuilt.withExpansion("a", false).withExpansion("a", true));
});
