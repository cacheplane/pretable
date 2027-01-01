import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { observeTurns } from "./turns.mjs";
const [shape, builder, measure, size, mode] = process.argv.slice(2);
const cooperative = mode === "prepare";

const { createColumnHelper, createLocalRowModel, prepareLocalRowModel } =
  await import(resolve("packages/core/dist/index.mjs"));
const pass = Number(process.env.PASS);
const n = Number(size),
  sum = measure === "sum",
  flat = shape === "flat",
  many = shape === "many",
  shuffled = shape === "shuffled";
// A permutation of all one million IDs makes sibling arrival order non-monotonic.
const rows = Array.from({ length: n }, (_, i) => {
  const id = shuffled ? (i * 65537) % n : i;
  return {
    id,
    market: id % 2 ? "West" : "East",
    desk: shuffled ? Math.floor(id / 8) : many ? Math.floor(id / 16) : id % 32,
    held: id % 7 === 1,
  };
});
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
    rowGroups: shuffled
      ? [{ columnId: "desk" }]
      : flat
        ? []
        : [{ columnId: "market" }, { columnId: "desk" }],
  },
  initialExpansion: {
    kind: shape === "expanded" || flat ? "expanded" : "collapsed",
  },
};
const observer = cooperative ? observeTurns() : undefined;
const before = process.memoryUsage().heapUsed;
const start = performance.now();
const model = cooperative
  ? await observer.start(prepareLocalRowModel, options)
  : createLocalRowModel(options);
const end = performance.now();
const heap = process.memoryUsage().heapUsed,
  peak = process.resourceUsage().maxRSS;
const key = [
  shape,
  cooperative ? builder + "-prepared" : builder,
  measure,
  n,
].join("-");
const ms = (x) => +x.toFixed(1);
const metrics = {
  shape,
  pass,
  builder,
  measure,
  n,
  ms: ms(end - start),
  heapMiB: ms((heap - before) / 2 ** 20),
  peakMiB: ms(peak / 1024),
};
if (cooperative) Object.assign(metrics, structuredClone(observer.summary(n)));
else console.log("BUILD_RESULT", JSON.stringify(metrics));
const initial = model.getState().snapshot;
const groups = shuffled ? n / 8 : many ? 2 + 2 * (n / 16) : flat ? 0 : 34;
assert.equal(
  initial.visibleRowCount,
  shuffled ? groups : flat ? n : shape === "expanded" ? n + groups : 2,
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
      if (shuffled) assert.equal(desk, branches - 1);
      const count = shuffled ? 8 : root ? n / 2 : many ? 8 : n / 32;
      const first = shuffled
        ? 8 * desk
        : (root ? 0 : many ? 16 * desk : desk) +
          ((root || many) && market === "West" ? 1 : 0);
      assert.equal(item.childCount, count);
      if (sum)
        assert.equal(
          item.aggregates.id,
          (count *
            (2 * first +
              (count - 1) * (shuffled ? 1 : root || many ? 2 : 32))) /
            2,
        );
    } else {
      data++;
      const id = item.rowId;
      assert.equal(seen[id], 0);
      seen[id] = 1;
      assert.equal(item.row.id, id);
      if (!flat) {
        if (!shuffled) assert.equal(item.row.market, market);
        assert.equal(item.row.desk, desk);
      }
    }
  }
}
assert.equal(data, n);
assert.equal(branches, groups);
const digest = hash.digest("hex");
writeFileSync(process.env.RESULTS + "/" + key + ".txt", digest);
console.log(
  cooperative ? "PREP_PARITY_RESULT" : "PARITY_RESULT",
  JSON.stringify({ key, pass, digest, branches, data, slots }),
);
if (n===1000000 && process.env.RESULTS.includes("untraced-")) {
  const refs=Array.from({length:32768},(_,i)=>{
    const rank=(i*65537)%n;
    const ref={kind:"data",rowId:snapshot.dataRowAt(rank).rowId};
    assert.equal(snapshot.dataIndexOf(ref),rank);
    return ref;
  });
  const times=[];
  for(let pass=0;pass<3;pass++){
    const start=process.threadCpuUsage();
    let tot=0;
    for(const ref of refs)tot+=snapshot.dataIndexOf(ref);
    const used=process.threadCpuUsage(start);
    times.push((used.user+used.system)/1000);
    assert.equal(tot,refs.reduce((v,_,i)=>v+(i*65537)%n,0));
  }
  console.log("LOOKUP_RESULT",JSON.stringify({builder,shape,pass,median:times.sort((a,b)=>a-b)[1]}));
}
model.dispose();
if (cooperative) {
  const abort = await observer.verifyAbort(prepareLocalRowModel, options);
  console.log("PREP_RESULT", JSON.stringify({ ...metrics, abort }));
}
