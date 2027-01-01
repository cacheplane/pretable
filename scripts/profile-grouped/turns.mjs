import {writeFileSync} from "node:fs";
import { PerformanceObserver } from "node:perf_hooks";
import assert from "node:assert/strict";
import { setImmediate as nextTurn } from "node:timers/promises";

// Each preparation process installs this scheduler. Time the
// actual task body, including any synchronous finalization and rescheduling.
// Scheduler queueing and time between turns remain in total elapsed time.
export function observeTurns() {
  assert.equal(process.versions.node.split(".")[0], "24");
  assert.equal(globalThis.scheduler, undefined);
  const boundaries=[]; const origin=Number(process.hrtime.bigint()/1000n)-performance.now()*1000; const cpu = [],
    wall = [];
  let posted = 0;
  const slow = [],
    gc = [],
    peaks = {}, byPhase = {};
  const observer = new PerformanceObserver((list) =>
    gc.push(...list.getEntries()),
  );
  observer.observe({ entryTypes: ["gc"] });
  function timed(task) {
    const start = performance.now();
    const before = process.threadCpuUsage();
    try {
      return task();
    } finally {
      const { user, system } = process.threadCpuUsage(before);
      wall.push(performance.now() - start);
      cpu.push((user + system) / 1000);
      const phase = phases.at(-1) ?? "setup";
      const block = byPhase[phase] ??= {turns:0,wall:0,cpu:0,over8:0};
      block.turns++;block.wall+=wall.at(-1);block.cpu+=cpu.at(-1);
      if(cpu.at(-1)>8)block.over8++;
      peaks[phase] = Math.max(peaks[phase] ?? 0, cpu.at(-1));
      if (wall.at(-1) > 5 || cpu.at(-1) > 5)
        slow.push({
          start,
          phase: phases.at(-1),
          turn: cpu.length,
          ms: wall.at(-1),
          cpu: cpu.at(-1),
          heap: Math.round(process.memoryUsage().heapUsed / 1048576),
        });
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
        prepare(options, { onPhaseChange: (phase) => {boundaries.push([phase,Number(process.hrtime.bigint()/1000n)]); phases.push(phase)} }),
      );
    },
    summary(n) {
      gc.push(...observer.takeRecords());
      observer.disconnect();writeFileSync(process.env.RESULTS+"/bounds.json",JSON.stringify({origin,boundaries,end:Number(process.hrtime.bigint()/1000n),slow}));
      for (const x of slow) {
        x.gc = gc
          .filter(
            (e) =>
              e.startTime < x.start + x.ms &&
              e.startTime + e.duration > x.start,
          )
          .reduce((s, e) => s + e.duration, 0);
      }
      console.log(
        "PAUSE_RESULT",
        JSON.stringify({
          args: process.argv.slice(2, 5),
          n: slow.length,
          slow: slow.sort((a, b) => b.cpu - a.cpu).slice(0, 12),
          longGC: gc
            .filter((e) => e.duration > 15)
            .map((e) => [e.detail.kind, e.duration]),
        }),
      );
      for(const x of slow){
        const phase=byPhase[x.phase??"setup"];
        for(const [metric,val] of [["cpu",x.cpu],["wall",x.ms]])if(val>8){
          const key=metric+"Over"+(x.gc?"WithGC":"WithoutGC");
          phase[key]=(phase[key]||0)+1;
        }
      }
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
      return { turns, phases, peaks, byPhase, gcMs:gc.reduce((s,e)=>s+e.duration,0), cpuMs: stats(cpu), wallMs: stats(wall) };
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
