// Run with Node 24 after building @pretable-internal/row-model.
// Each child builds exactly one model. tsx resolves the workspace build's
// extensionless ESM imports. Nothing here is included in the public packages.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const [, , child] = process.argv;
if (!child) {
  const jobs = [{ size: 10_000, count: 1, retention: true }];
  for (const size of [10_000, 1_000_000])
    for (const grouped of [false, true])
      for (const count of [1, 256]) jobs.push({ size, grouped, count });
  for (const job of jobs) {
    const result = spawnSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "--expose-gc",
        "--max-old-space-size=6144",
        fileURLToPath(import.meta.url),
        JSON.stringify(job),
      ],
      { stdio: "inherit" },
    );
    if (result.status !== 0)
      throw new Error(
        `Probe failed ${JSON.stringify(job)}: ${result.error ?? result.signal ?? result.status}`,
      );
  }
} else {
  await measure(JSON.parse(child));
}

function heap() {
  global.gc();
  return process.memoryUsage().heapUsed;
}

function p95(values) {
  const sorted = values.sort((a, b) => a - b);
  return Number(sorted[Math.ceil(values.length * 0.95) - 1].toFixed(5));
}

async function measure({ size, count, grouped = false, retention }) {
  const { createColumnHelper, createModelHistory, createPersistentMap } =
    await import("../packages/row-model/dist/index.js");
  const { createInstrumentedLocalRowModel } =
    await import("../packages/row-model/dist/diagnostics.js");
  const column = createColumnHelper();
  const baseline = heap();
  const { model, diagnostics } = createInstrumentedLocalRowModel({
    rows: Array.from({ length: size }, (_, id) => ({
      id,
      team: String(id % 32),
      score: id,
    })),
    columns: [
      column.accessor("team", { type: "text" }),
      column.accessor("score", { type: "number", aggregate: "sum" }),
    ],
    query: {
      filters: [],
      sort: [],
      rowGroups: grouped ? [{ columnId: "team" }] : [],
    },
  });
  const modelHeap = heap() - baseline;
  // Same model, IDs and columns without a controller. Run this comparison
  // before binding history, outside all of the timed gesture loops.
  const ordinaryCommit = [];
  if (!retention) {
    for (let i = 0; i < 80; i++) {
      const update = Array.from({ length: count }, (_, id) => ({
        id,
        changes: { score: 1000 + i },
      }));
      const start = performance.now();
      const result = model.applyTransaction({ update });
      const elapsed = performance.now() - start;
      assert.equal(result.updated, count);
      if (i >= 20) ordinaryCommit.push(elapsed);
    }
  }
  const history = createModelHistory(model, { owner: 1, policy: "allow-all" });
  const gesture = count === 1 ? "edit" : "paste";
  const capture = [],
    validation = [],
    commit = [],
    commitCpu = [];
  let peak = 0;
  let sequence = 0;

  async function change() {
    const start = performance.now();
    const lease = history.begin(gesture);
    if (gesture === "paste") assert.ok(lease.preflight(count, 1));
    sequence++;
    const score = -sequence;
    // This headless workload stages one cell and its numeric patch per row.
    const cells = Array.from({ length: count }, (_, rowId) => {
      assert.ok(lease.reserve(96, rowId, "score", score));
      assert.ok(lease.capture(rowId));
      return { rowId, columnId: "score", changes: { score } };
    });
    const captured = performance.now();
    assert.ok(cells.every(({ changes }) => Number.isFinite(changes.score)));
    const cpuStart = process.threadCpuUsage();
    const validated = performance.now();
    const result = await lease.submit(cells);
    const done = performance.now();
    const cpu = process.threadCpuUsage(cpuStart);
    assert.equal(result.status, "committed");
    assert.equal(result.changedFields, count);
    const snapshot = history.getSnapshot();
    assert.equal(snapshot.pending, undefined);
    peak = Math.max(peak, snapshot.lastResult.pendingBytes);
    assert.ok(peak <= 1024 ** 2 && snapshot.retainedBytes <= 8 * 1024 ** 2);
    assert.ok(snapshot.undoCount + snapshot.redoCount <= 100);
    if (!retention) {
      capture.push(captured - start);
      validation.push(validated - captured);
      commit.push(done - validated);
      // Use as a diagnostic alongside wall time. This omits descheduling
      // and background workers and does not replace the processing gate.
      commitCpu.push((cpu.user + cpu.system) / 1000);
    }
  }

  if (retention) {
    const samples = [];
    for (let i = 1; i <= 10_000; i++) {
      await change();
      if (i % 1000 === 0) samples.push(heap());
    }
    const { retainedBytes, evictions } = history.getSnapshot();
    assert.equal(evictions, 9900);
    for (let i = 0; i < 50; i++)
      assert.equal((await history.undo()).status, "committed");
    const split = history.getSnapshot();
    assert.deepEqual(
      [split.undoCount, split.redoCount, split.retainedBytes],
      [50, 50, retainedBytes],
    );
    history.clear();
    assert.equal(history.getSnapshot().retainedBytes, 0);
    console.log(
      JSON.stringify({
        size,
        steps: sequence,
        samples,
        retainedBytes,
        evictions,
        peak,
        afterClear: heap(),
        retention: diagnostics.read().retention,
      }),
    );
  } else {
    for (let i = 0; i < 20; i++) await change();
    capture.length = validation.length = commit.length = commitCpu.length = 0;
    diagnostics.resetWork();
    const before = model.getState().snapshot.revision;
    for (let i = 0; i < 60; i++) await change();
    assert.equal(model.getState().snapshot.revision - before, commit.length);
    const measured = commit.length;
    const { rowsEvaluated, groupNodesCopied, orderNodesCopied } =
      diagnostics.read().work;
    assert.equal(rowsEvaluated, commit.length * count);
    const { retainedBytes, evictions } = history.getSnapshot();
    const times = {
      capture: p95(capture),
      validation: p95(validation),
      commit: p95(commit),
      commitThreadCpu: p95(commitCpu),
      ordinary: p95(ordinaryCommit),
    };

    // Count successful indexed source-record lookups outside timed iterations.
    // Compare the same touched IDs against a normal model transaction.
    const map = Object.getPrototypeOf(createPersistentMap());
    const get = map.get;
    let visits = 0;
    let ordinary;
    map.get = function (id) {
      const record = get.call(this, id);
      if (record && record.row?.id === id && record.rowId === id) visits++;
      return record;
    };
    try {
      diagnostics.resetWork();
      const update = Array.from({ length: count }, (_, id) => ({
        id,
        changes: { score: 10 },
      }));
      assert.equal(model.applyTransaction({ update }).updated, count);
      assert.equal(diagnostics.read().work.rowsEvaluated, count);
      ordinary = visits;
      visits = 0;
      await change();
    } finally {
      map.get = get;
    }
    assert.ok(ordinary >= count && visits >= ordinary);
    console.log(
      JSON.stringify({
        size,
        grouped,
        count,
        modelHeap,
        p95Ms: times,
        rowsEvaluated: rowsEvaluated / measured,
        groupNodesCopied: groupNodesCopied / measured,
        orderNodesCopied: orderNodesCopied / measured,
        ordinary,
        visits,
        retainedBytes,
        evictions,
        peak,
      }),
    );
  }
  history.dispose();
  model.dispose();
}
