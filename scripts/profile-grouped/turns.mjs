import assert from "node:assert/strict";
import { setImmediate as nextTurn } from "node:timers/promises";

// Only the candidate preparation process installs this scheduler. Time the
// actual task body, including any synchronous finalization and rescheduling.
// Scheduler queueing and time between turns remain in total elapsed time.
export function observeTurns() {
  assert.equal(process.versions.node.split(".")[0], "24");
  assert.equal(globalThis.scheduler, undefined);
  const cpu = [],
    wall = [];
  let posted = 0;
  function timed(task) {
    const start = performance.now();
    const before = process.threadCpuUsage();
    try {
      return task();
    } finally {
      const { user, system } = process.threadCpuUsage(before);
      wall.push(performance.now() - start);
      cpu.push((user + system) / 1000);
    }
  }
  globalThis.scheduler = {
    postTask(task, { signal } = {}) {
      posted++;
      return new Promise((resolve, reject) => {
        setImmediate(() => {
          if (signal?.aborted) return reject(signal.reason);
          try {
            resolve(timed(task));
          } catch (error) {
            reject(error);
          }
        });
      });
    },
  };
  const phases = [];
  function stats(samples) {
    const [setup, ...tasks] = samples;
    tasks.sort((a, b) => a - b);
    return {
      setup,
      p95: tasks[Math.ceil(tasks.length * 0.95) - 1],
      max: tasks.at(-1),
    };
  }
  return {
    start(prepare, options) {
      return timed(() =>
        prepare(options, { onPhaseChange: (phase) => phases.push(phase) }),
      );
    },
    summary(n) {
      const turns = cpu.length - 1;
      assert.equal(turns, posted);
      assert.ok(
        turns >= (n === 1000000 ? 100 : 1),
        "Expected cooperative turns",
      );
      assert.deepEqual(phases, [
        "validating",
        "evaluating",
        "indexing",
        "finalizing",
      ]);
      return { turns, phases, cpuMs: stats(cpu), wallMs: stats(wall) };
    },
    async verifyAbort(prepare, options) {
      const controller = new AbortController();
      let reads = 0;
      const start = cpu.length;
      const work = prepare(
        {
          ...options,
          getRowId(row) {
            reads++;
            return row.id;
          },
        },
        { signal: controller.signal },
      );
      // Abort between tasks once ID extraction has actually started.
      // Bound the probe even if the scheduler never runs or ID reads stop.
      const rejection = assert.rejects(work, { name: "AbortError" });
      const deadline = performance.now() + 60000;
      while (!reads && performance.now() < deadline) await nextTurn();
      const turns = cpu.length - start;
      const atAbort = { reads, turns, posted };
      controller.abort();
      await rejection;
      await nextTurn();
      await nextTurn();
      assert.ok(turns > 0 && reads > 0 && reads < options.rows.length);
      assert.deepEqual({ reads, turns: cpu.length - start, posted }, atAbort);
      return { reads, turns };
    },
  };
}
