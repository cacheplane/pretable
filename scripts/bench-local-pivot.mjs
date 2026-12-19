import assert from "node:assert/strict";
import { cpus, release } from "node:os";
import { PerformanceObserver } from "node:perf_hooks";
import { setImmediate as nextTurn } from "node:timers/promises";
import {
  createColumnHelper,
  createLocalRowModel,
} from "../packages/core/dist/index.mjs";

assert(global.gc, "Run with node --expose-gc scripts/bench-local-pivot.mjs");
const helper = createColumnHelper();
const columns = [
  helper.accessor("region", { type: "text" }),
  helper.accessor("quarter", { type: "text" }),
  helper.accessor("amount", { type: "number" }),
];
const config = {
  rows: "region",
  columns: "quarter",
  measure: { kind: "sum", field: "amount" },
};
const snapshot = {
  sourceId: "orders",
  generation: 1,
  coverage: "complete",
  canInspect: true,
  pivotFields: ["region", "quarter", "amount"],
  detailFields: ["amount"],
};
const scope = { getSnapshot: () => snapshot, subscribe: () => () => {} };

function p95(samples) {
  return samples.sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1];
}
async function heap() {
  // Clear the async continuation stack and the last scheduled callback before
  // sampling. A single GC inside the workload still sees the model as live.
  for (let i = 0; i < 4; i++) {
    await nextTurn();
    global.gc();
  }
  return process.memoryUsage().heapUsed;
}

async function exercise(name, count, rounds) {
  const skewed = name === "skewed";
  const rows = Array.from({ length: count }, (_, id) => {
    const key = skewed ? (id % 1000 === 0 ? id / 1000 : 0) : id;
    return { id, region: "R" + key, quarter: "Q" + (key % 50), amount: 1 };
  });
  const commits = [],
    builds = [],
    finalSlices = [];
  let sliceCount = 0,
    lastSlice = 0,
    maxSlice = 0,
    maxSliceStart = 0;
  // Keep GC pauses in wall time and report any overlap with the slowest slice.
  const collections = [];
  const observer = new PerformanceObserver((list) => {
    for (const { startTime, duration } of list.getEntries())
      collections.push({ startTime, duration });
  });
  observer.observe({ entryTypes: ["gc"] });
  const model = createLocalRowModel({
    rows,
    columns,
    // Instrument the public build without changing the runtime's slice budget.
    transitionScheduler: {
      schedule(task) {
        const handle = setImmediate(() => {
          const start = performance.now();
          task();
          lastSlice = performance.now() - start;
          if (lastSlice > maxSlice) {
            maxSlice = lastSlice;
            maxSliceStart = start;
          }
          sliceCount++;
        });
        return () => clearImmediate(handle);
      },
    },
  });
  const session = model.createPivot(scope);
  const start = performance.now();
  let cancelled = 0;
  for (let i = 0; i < rounds; i++) {
    if (name === "cancellation") {
      for (let j = 0; j < 5; j++) {
        const before = sliceCount;
        const pending = session.build(config);
        await nextTurn();
        assert(sliceCount > before);
        pending.cancel();
        assert.equal((await pending.finished).status, "cancelled");
        cancelled++;
      }
    }
    const began = performance.now();
    const report = await session.build(config).finished;
    builds.push(performance.now() - began);
    finalSlices.push(lastSlice);
    assert.equal(report.status, "ready", report.reason);
    assert.equal(report.rows.length, skewed ? count / 1000 : count);
    assert.equal(report.columns.length, 50);
    const total = report.lookup(null, null);
    assert.equal(total.value, count + i);
    assert.equal(total.matchCount, count);
    const first = report.lookup(report.rows[0].key, report.columns[0].key);
    assert.equal(first.matchCount, skewed ? count - count / 1000 + 1 : 1);
    const detail = await report.details(null, null).finished;
    assert.equal(detail.status, "ready");
    assert.equal(detail.records.length, 100);
    assert.equal(detail.records[0].values.amount, i + 1);
    // Include invalidating the report and its live detail page in each commit.
    const before = performance.now();
    const result = model.applyTransaction({
      update: [{ id: 0, changes: { amount: i + 2 } }],
    });
    commits.push(performance.now() - before);
    assert.equal(result.updated, 1);
    assert.equal(report.valid, false);
    assert.equal(detail.valid, false);
  }
  const totalMs = performance.now() - start;
  session.dispose();
  model.dispose();
  await nextTurn();
  observer.disconnect();
  const overlappingGcMs = collections.reduce(
    (ms, { startTime, duration }) =>
      ms +
      Math.max(
        0,
        Math.min(startTime + duration, maxSliceStart + maxSlice) -
          Math.max(startTime, maxSliceStart),
      ),
    0,
  );
  assert(sliceCount > rounds);
  return {
    name,
    count,
    rounds,
    cancelled,
    totalMs,
    buildP95Ms: p95(builds),
    sliceCount,
    maxSliceMs: maxSlice,
    overlappingGcMs,
    finalSliceP95Ms: p95(finalSlices),
    commitP95Ms: p95(commits),
  };
}

console.log({
  node: process.version,
  platform: process.platform,
  release: release(),
  cpu: cpus()[0].model,
});
await exercise("sparse", 1000, 3);
for (const name of ["sparse", "skewed", "cancellation"]) {
  const before = await heap();
  const result = await exercise(name, name === "skewed" ? 100_000 : 10_000, 20);
  const retainedHeapBytes = (await heap()) - before;
  console.log(
    JSON.stringify({ ...result, retainedHeapBytes }, (_, value) =>
      typeof value === "number" ? Number(value.toFixed(3)) : value,
    ),
  );
  assert(result.maxSliceMs <= 8, "Maximum scheduled slice exceeded 8 ms");
  assert(result.commitP95Ms <= 8, "Commit p95 exceeded 8 ms");
}
