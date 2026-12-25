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
const axes = { rows: "region", columns: "quarter" };
const measures = [
  { kind: "sum", field: "amount" },
  { kind: "count" },
  { kind: "min", field: "amount" },
  { kind: "max", field: "amount" },
];
// Run the whole suite, or pass one or more fixture names after the script.
// Preserve the original 10,000 x 50 single, 100,000 skew and cancellation
// workloads. Dense fixtures have two records at every intersection.
const fixtures = [
  { name: "sparse", width: 1 },
  { name: "sparse-2", width: 2 },
  { name: "sparse-4", width: 4 },
  { name: "dense", width: 1, dense: true },
  { name: "dense-2", width: 2, dense: true },
  { name: "dense-4", width: 4, dense: true },
  { name: "skewed", width: 1, skewed: true },
  { name: "cancellation", width: 1 },
];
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

// Cross-check every intersection (including holes) and margin once outside
// the timed rounds. Source amounts are small positive integers, so ordinary
// JavaScript arithmetic is exact and independent of the model's aggregators.
function verify(report, rows, width) {
  const byRegion = Map.groupBy(rows, (row) => row.region);
  const byQuarter = Map.groupBy(rows, (row) => row.quarter);
  function check(row, column, records) {
    const amounts = records.map((record) => record.amount);
    const expected = [
      amounts.reduce((a, b) => a + b, 0),
      amounts.length,
      amounts.reduce((a, b) => Math.min(a, b), Infinity),
      amounts.reduce((a, b) => Math.max(a, b), -Infinity),
    ];
    for (let i = 0; i < width; i++) {
      const cell = report.lookup(row, column, report.measures?.[i].key);
      assert.equal(cell.matchCount, amounts.length);
      assert.equal(cell.contributorCount, amounts.length);
      assert.equal(cell.value, amounts.length ? expected[i] : null);
    }
  }
  check(null, null, rows);
  for (const col of report.columns)
    check(null, col.key, byQuarter.get(col.value));
  for (const row of report.rows) {
    const records = byRegion.get(row.value);
    check(row.key, null, records);
    const cells = Map.groupBy(records, (record) => record.quarter);
    for (const col of report.columns)
      check(row.key, col.key, cells.get(col.value) ?? []);
  }
}

async function exercise(
  { name, width, skewed, dense },
  rounds,
  validate = false,
) {
  const count = skewed ? 100_000 : 10_000;
  const quarters = dense || width === 4 ? 25 : 50;
  const regions = dense ? count / 2 / quarters : skewed ? count / 1000 : count;
  const rows = Array.from({ length: count }, (_, id) => {
    const key = skewed ? (id % 1000 === 0 ? id / 1000 : 0) : id;
    const region = dense ? Math.floor(id / quarters) % regions : key;
    const amount = dense || width > 1 ? 1 + (id % 97) : 1;
    return {
      id,
      region: "R" + region,
      quarter: "Q" + (key % quarters),
      amount,
    };
  });
  const sum = rows.reduce((total, row) => total + row.amount, 0);
  const config =
    width === 1
      ? { ...axes, measure: measures[0] }
      : { ...axes, measures: measures.slice(0, width) };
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
  const build = () =>
    width === 1 ? session.build(config) : session.buildMulti(config);
  const start = performance.now();
  let maxReadyHeapBytes = 0;
  let cancelled = 0;
  let totalMs;
  try {
    for (let i = 0; i < rounds; i++) {
      if (name === "cancellation") {
        for (let j = 0; j < 5; j++) {
          const before = sliceCount;
          const pending = build();
          await nextTurn();
          assert(sliceCount > before);
          pending.cancel();
          assert.equal((await pending.finished).status, "cancelled");
          cancelled++;
        }
      }
      const began = performance.now();
      const report = await build().finished;
      builds.push(performance.now() - began);
      finalSlices.push(lastSlice);
      assert.equal(report.status, "ready", report.reason);
      maxReadyHeapBytes = Math.max(
        maxReadyHeapBytes,
        process.memoryUsage().heapUsed,
      );
      assert.equal(report.rows.length, regions);
      assert.equal(report.columns.length, quarters);
      assert.equal(report.measures?.length ?? 1, width);
      if (validate) verify(report, rows, width);
      const key = report.measures?.[0].key;
      const total = report.lookup(null, null, key);
      assert.equal(total.value, sum + i);
      assert.equal(total.matchCount, count);
      const first = report.lookup(
        report.rows[0].key,
        report.columns[0].key,
        key,
      );
      assert.equal(
        first.matchCount,
        skewed ? count - count / 1000 + 1 : dense ? 2 : 1,
      );
      const detail = await report.details(null, null, key).finished;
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
    totalMs = performance.now() - start;
  } finally {
    session.dispose();
    model.dispose();
    await nextTurn();
    observer.disconnect();
  }
  // Restrict GC totals to the timed interval, excluding model setup and disposal.
  const timedGc = collections.filter(
    ({ startTime }) => startTime >= start && startTime < start + totalMs,
  );
  const overlappingGcMs = timedGc.reduce(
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
    regions,
    quarters,
    measures: width,
    rounds,
    cancelled,
    totalMs,
    buildP95Ms: p95(builds),
    sliceCount,
    maxSliceMs: maxSlice,
    maxReadyHeapBytes,
    gcCount: timedGc.length,
    gcMs: timedGc.reduce((ms, entry) => ms + entry.duration, 0),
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
const names = process.argv.slice(2);
for (const name of names)
  assert(
    fixtures.some((f) => f.name === name),
    "Unknown fixture " +
      name +
      ". Choose " +
      fixtures.map((f) => f.name).join(", "),
  );
for (const fixture of fixtures) {
  if (names.length && !names.includes(fixture.name)) continue;
  try {
    await exercise(fixture, 1, true);
    const before = await heap();
    const result = await exercise(fixture, 20);
    const retainedHeapBytes = (await heap()) - before;
    console.log(
      JSON.stringify({ ...result, retainedHeapBytes }, (_, value) =>
        typeof value === "number" ? Number(value.toFixed(3)) : value,
      ),
    );
    assert(result.maxSliceMs <= 8, "Maximum scheduled slice exceeded 8 ms");
    assert(result.commitP95Ms <= 8, "Commit p95 exceeded 8 ms");
  } catch (error) {
    console.error(fixture.name, error);
    process.exitCode = 1;
  }
}
