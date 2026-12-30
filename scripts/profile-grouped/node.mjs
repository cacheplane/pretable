import assert from "node:assert/strict";
import { Session } from "node:inspector/promises";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import {
  createColumnHelper,
  createLocalRowModel,
} from "../../packages/core/dist/index.mjs";
const [shape, builder, measure, size] = process.argv.slice(2);
const n = Number(size),
  sum = measure === "sum",
  flat = shape === "flat",
  many = shape === "many";
const rows = Array.from({ length: n }, (_, id) => ({
  id,
  market: id % 2 ? "West" : "East",
  desk: many ? Math.floor(id / 16) : id % 32,
  held: id % 7 === 1,
}));
const c = createColumnHelper();
const options = {
  rows: [...rows],
  columns: [
    c.accessor("market", { type: "text" }),
    c.accessor("desk", { type: "number" }),
    c.accessor("id", { type: "number", ...(sum ? { aggregate: "sum" } : {}) }),
  ],
  query: {
    filters: [],
    sort: [],
    rowGroups: flat ? [] : [{ columnId: "market" }, { columnId: "desk" }],
  },
  initialExpansion: {
    kind: shape === "expanded" || flat ? "expanded" : "collapsed",
  },
};
const marks = {};
globalThis.__mark = (name) => {
  marks[name] = performance.now();
};
globalThis.__draft = builder === "draft";
const session = new Session();
session.connect();
await session.post("Profiler.enable");
await session.post("Profiler.setSamplingInterval", { interval: 2000 });
await session.post("Profiler.start");
const before = process.memoryUsage().heapUsed;
const start = performance.now();
const model = createLocalRowModel(options);
const end = performance.now();
const heap = process.memoryUsage().heapUsed,
  peak = process.resourceUsage().maxRSS;
const { profile } = await session.post("Profiler.stop");
session.disconnect();
const key = [shape, builder, measure, n].join("-");
writeFileSync("profiles/" + key + ".cpuprofile", JSON.stringify(profile));
const byId = new Map(),
  parents = new Map();
for (const node of profile.nodes) {
  byId.set(node.id, node.callFrame.functionName || "anonymous");
  for (const child of node.children ?? []) parents.set(child, node.id);
}
const self = new Map(),
  inclusive = new Map();
function inc(map, id) {
  map.set(id, (map.get(id) ?? 0) + 1);
}
for (const sample of profile.samples) {
  inc(self, byId.get(sample));
  const names = new Set();
  for (let id = sample; id; id = parents.get(id)) names.add(byId.get(id));
  for (const name of names) inc(inclusive, name);
}
const top = (m) =>
  Object.fromEntries(
    [...m]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 24)
      .map(([name, count]) => [
        name,
        +((100 * count) / profile.samples.length).toFixed(2),
      ]),
  );
const ms = (x) => +x.toFixed(1);
const metrics = {
  shape,
  builder,
  measure,
  n,
  ms: ms(end - start),
  store: ms(marks.stored - marks.store),
  index: ms(marks.indexed - marks.index),
  insert: ms(marks.seal - marks.insert),
  seal: ms(marks.indexed - marks.seal),
  heapMiB: ms((heap - before) / 2 ** 20),
  peakMiB: ms(peak / 1024),
  samples: profile.samples.length,
  self: top(self),
  inclusive: top(inclusive),
};
console.log("CPU_RESULT", JSON.stringify(metrics));
assert(Number.isFinite(metrics.store + metrics.index));
if (!flat)
  assert(Number.isFinite(globalThis.__draft ? marks.seal : marks.persistent));
const initial = model.getState().snapshot;
const groups = many ? 2 + 2 * (n / 16) : flat ? 0 : 34;
assert.equal(
  initial.visibleRowCount,
  flat ? n : shape === "expanded" ? n + groups : 2,
);
const hash = createHash("sha256");
hash.update(JSON.stringify(initial.range(0, 2)));
const source = initial.ɵgroupSelection;
assert.equal(source.total(), n);
let slots = 0;
for (const slot of source.matchingSlots()) {
  hash.update(source.idAt(slot) + ",");
  slots++;
}
assert.equal(slots, n);
if (!flat && shape !== "expanded") model.expandAll();
const snapshot = model.getState().snapshot;
assert.equal(snapshot.visibleRowCount, n + groups);
let data = 0,
  branches = 0;
const seen = new Uint8Array(n);
let market, desk;
for (let offset = 0; offset < snapshot.visibleRowCount; offset += 2048) {
  const chunk = snapshot.range(offset, offset + 2048);
  hash.update(JSON.stringify(chunk));
  for (const item of chunk) {
    if (item.kind === "group") {
      branches++;
      const root = item.columnId === "market";
      if (root) market = item.value;
      else desk = item.value;
      const count = root ? n / 2 : many ? 8 : n / 32;
      const first =
        (root ? 0 : many ? 16 * desk : desk) +
        ((root || many) && market === "West" ? 1 : 0);
      assert.equal(item.childCount, count);
      if (sum)
        assert.equal(
          item.aggregates.id,
          (count * (2 * first + (count - 1) * (root || many ? 2 : 32))) / 2,
        );
    } else {
      data++;
      const id = item.rowId;
      assert.equal(seen[id], 0);
      seen[id] = 1;
      assert.equal(item.row.id, id);
      if (!flat) {
        assert.equal(item.row.market, market);
        assert.equal(item.row.desk, desk);
      }
    }
  }
}
assert.equal(data, n);
assert.equal(branches, groups);
const digest = hash.digest("hex");
writeFileSync("profiles/" + key + ".txt", digest);
console.log(
  "PARITY_RESULT",
  JSON.stringify({ key, digest, branches, data, slots }),
);
model.dispose();
