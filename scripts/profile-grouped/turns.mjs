import {Session} from "node:inspector";
import { PerformanceObserver } from "node:perf_hooks";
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
  const session = new Session();
  session.connect();
  const sampling=process.env.MODE!=="cpu";
  const trackCollected=process.env.MODE==="total";
  if(sampling) session.post("HeapProfiler.startSampling",{samplingInterval: 65536, includeObjectsCollectedByMajorGC:trackCollected,includeObjectsCollectedByMinorGC:trackCollected},err=>{if(err)throw err;});
  function snapshot(phase) {
    if(!sampling || !session.connected && phase==="validating")return;
    if(!trackCollected)global.gc();
    const heap=Math.round(process.memoryUsage().heapUsed/1048576);
    session.post("HeapProfiler.getSamplingProfile",(err,{profile})=>{
      if(err)throw err;
      const stack=[],calls={};
      let total=0;
      function visit(t){
        stack.push((t.callFrame.functionName||"?")+":"+(t.callFrame.lineNumber+1));
        if(t.selfSize){
          total+=t.selfSize;
          const name=stack.slice(-3).join("/");
          calls[name]=(calls[name]||0)+t.selfSize;
        }
        for(const c of t.children)visit(c);
        stack.pop();
      }
      visit(profile.head);
      console.log("SAMPLING_RESULT",JSON.stringify({builder:process.argv[3],mode:process.env.MODE,shape:process.argv[2],measure:process.argv[4],phase,heap,total:Math.round(total/1048576),top:Object.entries(calls).sort((a,b)=>b[1]-a[1]).slice(0,32).map(([n,m])=>[n,+(m/1048576).toFixed(2)])}));
    });
  }
  if(!sampling)session.post("Profiler.enable");
  if(!sampling)session.post("Profiler.setSamplingInterval",{interval:500});
  const origin = performance.now();
  if(!sampling)session.post("Profiler.start");
  let posted = 0;
  const slow = [], gc = [];
  const observer = new PerformanceObserver(list=>gc.push(...list.getEntries()));
  observer.observe({entryTypes:["gc"]});
  function timed(task) {
    const start = performance.now();
    const before = process.threadCpuUsage();
    try {
      return task();
    } finally {
      const { user, system } = process.threadCpuUsage(before);
      wall.push(performance.now() - start);
      cpu.push((user + system) / 1000);
      if(wall.at(-1)>5 || cpu.at(-1)>5) slow.push({start, phase:phases.at(-1),turn:cpu.length,ms:wall.at(-1),cpu:cpu.at(-1),heap:Math.round(process.memoryUsage().heapUsed/1048576)});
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
        prepare(options, { onPhaseChange: (phase) => {snapshot(phase);phases.push(phase);} }),
      );
    },
    summary(n) {
      gc.push(...observer.takeRecords());
      observer.disconnect();
      for(const x of slow){
        x.gc=gc.filter(e=>e.startTime<x.start+x.ms && e.startTime+e.duration>x.start).reduce((s,e)=>s+e.duration,0);
      }
      console.log("PAUSE_RESULT",JSON.stringify({args:process.argv.slice(2,5),n:slow.length,slow:slow.sort((a,b)=>b.cpu-a.cpu).slice(0,12),longGC:gc.filter(e=>e.duration>15).map(e=>[e.detail.kind,e.duration])}));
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
      if(sampling){snapshot("published");session.post("HeapProfiler.stopSampling");session.disconnect();}
      else session.post("Profiler.stop", (err,{profile:p}) => {
        if(err)throw err;
        session.disconnect();
        const nodes=new Map(p.nodes.map(x=>[x.id,x.callFrame.functionName||x.callFrame.url.slice(-20)]));
        const parent=new Map();
        for(const node of p.nodes) for (const child of (node.children||[]))parent.set(child,node.id);
        for(const x of slow.slice(0,8)){
          let t=origin, data={};
          for(let i=0;i<p.samples.length;i++) {
            t+=p.timeDeltas[i]/1000;
            if(t<x.start+3||t>x.start+x.ms-3) continue;
            const id=p.samples[i], name=[nodes.get(id),nodes.get(parent.get(id)),nodes.get(parent.get(parent.get(id)))].join("/");
            data[name]=(data[name]||0)+1;
          }
          console.log('STACK_RESULT',JSON.stringify({builder:process.argv[3],mode:process.env.MODE,shape:process.argv[2],builder:process.argv[3],phase:x.phase,duration:x.ms,cpu:x.cpu,top:Object.entries(data).sort((a,b)=>b[1]-a[1]).slice(0,5)}));
        }
      });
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
