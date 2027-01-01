import assert from "node:assert/strict";
import { resolve } from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
for (const ext of ["mjs", "cjs"]) {
  const path = resolve("packages/core/dist/index." + ext);
  const { createColumnHelper, createLocalRowModel } =
    ext === "mjs" ? await import(path) : require(path);
  const helper = createColumnHelper();
  const n = 4096;
  const options = {
    rows: Array.from({ length: n }, (_, id) => ({ id, k: id, cost: id })),
    columns: [helper.accessor("k", { type: "number" }),helper.accessor("cost",{type:"number",aggregate:"sum"})],
    query: { filters: [], sort: [], rowGroups: [{ columnId: "k" }] },
  };
  const counts = {}, sizes = new Map();
  const set = WeakMap.prototype.set,
    add = WeakSet.prototype.add;
  function count(obj, coll) {
    const name = obj?.constructor?.name;
    if (!coll.has(obj) && name) counts[name] = (counts[name] ?? 0) + 1;
  }
  let model;
  try {
    WeakMap.prototype.set = function (k, v) {
      if (!(v instanceof WeakMap) && k !== k?.constructor?.prototype) {
        count(k, this);
        if (["PersistentHashMap","TransientHashMap","PersistentOrderStatisticTree","TransientOrderStatisticTreeImpl","ScalarAggregateCell","TransientScalarAggregateCell"].includes(k?.constructor?.name)) sizes.set(this,(sizes.get(this)??0)+1);
      }
      return set.call(this, k, v);
    };
    WeakSet.prototype.add = function (k) {
      count(k, this);
      return add.call(this, k);
    };
    model = createLocalRowModel(options);
  } finally {
    WeakMap.prototype.set = set;
    WeakSet.prototype.add = add;
  }
  const snapshot = model.getState().snapshot;
  assert.equal(snapshot.visibleRowCount, n * 2);
  model.applyTransaction({ update: [{ id: 1, changes: { k: 0 } }] });
  assert.equal(model.getState().snapshot.visibleRowCount, n * 2 - 1);
  assert.equal(snapshot.visibleRowCount, n * 2);
  console.log(
    "ALLOC_RESULT",
    JSON.stringify({ version: process.env.VERSION, ext, n, counts, maxWrites:Math.max(...sizes.values()) }),
  );
  model.dispose();
  if (process.env.VERSION === "candidate") {
    for (const name of [
      "PersistentOrderStatisticTree",
      "TransientHashMap",
      "ScalarAggregateCell",
      "TransientScalarAggregateCell",
      "TransientOrderStatisticTreeImpl",
    ]) {
      assert.ok(counts[name] >= n && counts[name] < n + 24, name);
    }
    assert.ok(sizes.size>=12 && Math.max(...sizes.values())<=2048, "Bound per-class private storage");
    assert.equal(counts.TreeEditToken ?? 0, 0);
    // Two model-wide indexes, each with its empty and published map.
    // Packed drafts own one token each, independent of group count.
    assert.equal(counts.PackedMap, 4);
    assert.equal(counts.TransientEditToken, counts.PackedMap);
  }
}
