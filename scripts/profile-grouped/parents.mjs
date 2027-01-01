import assert from "node:assert/strict";
import { resolve } from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
for (const ext of ["mjs", "cjs"]) {
  const path = resolve("packages/core/dist/index." + ext);
  const { createColumnHelper, createLocalRowModel } =
    ext === "mjs" ? await import(path) : require(path);
  const helper = createColumnHelper();
  const n = 1024;
  const options = {
    rows: Array.from({ length: n }, (_, id) => ({ id, k: id, cost: id })),
    columns: [helper.accessor("k", { type: "number" }),helper.accessor("cost",{type:"number",aggregate:{init:()=>0,accumulate:(total,x)=>total+x,merge:(a,b)=>a+b,finalize:x=>x}})],
    query: { filters: [], sort: [], rowGroups: [{ columnId: "k" }] },
  };
  const counts = {};
  const set = WeakMap.prototype.set,
    add = WeakSet.prototype.add;
  function count(obj, coll) {
    const name = obj?.constructor?.name;
    if (!coll.has(obj) && name) counts[name] = (counts[name] ?? 0) + 1;
  }
  let model;
  try {
    WeakMap.prototype.set = function (k, v) {
      if (!(v instanceof WeakMap) && k !== k?.constructor?.prototype) count(k, this);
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
    JSON.stringify({ version: process.env.VERSION, ext, n, counts }),
  );
  model.dispose();
  if (process.env.VERSION === "candidate") {
    assert.equal(counts.PackedMap, 4);
    assert.equal(counts.TransientEditToken ?? 0, 0);
  }
}
