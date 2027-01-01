import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { build } from "vite";
const [shape, owner, size, mode] = process.argv.slice(2);
const cooperative = mode === "prepare";
if (cooperative) {
  assert.equal(owner, "model");
}
const n = Number(size);
const [{ output }] = await build({
  configFile: false,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  logLevel: "error",
  build: {
    write: false,
    lib: {
      entry: fileURLToPath(new URL("./frame.mjs", import.meta.url)),
      formats: ["es"],
    },
  },
});
const builder = process.env.VERSION;
const pass = Number(process.env.PASS);
for (const rule of pass === 1 ? [false, true] : [true, false]) {
  const pair = { builder, rule };
  const browser = await chromium.launch({
    args: ["--js-flags=--max-old-space-size=8192"],
  });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addStyleTag({
      content: output.find((chunk) => chunk.fileName.endsWith(".css")).source,
    });
    await page.addScriptTag({
      type: "module",
      content: output.find((chunk) => chunk.isEntry).code,
    });
    await page.waitForFunction(() => typeof globalThis.cold === "function");
    const cdp = await page.context().newCDPSession(page);
    const records=[];
    cdp.on("Tracing.dataCollected",({value})=>records.push(...value));
    await cdp.send("Tracing.start",{categories:"v8,blink.user_timing,disabled-by-default-v8.gc",transferMode:"ReportEvents"});
    const result = await page.evaluate((args) => globalThis.cold(args), {
      shape,
      owner,
      n,
      cooperative,
      ...pair,
    });
    const heap = await cdp.send("Runtime.getHeapUsage");
    const done = new Promise(resolve=>cdp.once("Tracing.tracingComplete",resolve));
    await cdp.send("Tracing.end");
    await done;
    const mark=records.find(e=>e.name==="profile-start");
    assert.ok(mark);
    const gc=records.filter(e=>e.tid===mark.tid && e.pid===mark.pid && e.ts>=mark.ts && e.ts<mark.ts+result.prepareMs*1000 && e.dur>0 && /GC|Scavenge|MarkCompact|GarbageCollect/i.test(e.name))
      .map(e=>({name:e.name,at:Math.round((e.ts-mark.ts)/1000),ms:Math.round(e.dur/1000)})).sort((a,b)=>b.ms-a.ms);
    let end=0, gcMs=0, gcOver16=0;
    for(const e of records.filter(e=>e.tid===mark.tid && e.pid===mark.pid && e.ts>=mark.ts && e.ts<mark.ts+result.prepareMs*1000 && e.dur>0 && /GC|Scavenge|MarkCompact|GarbageCollect/i.test(e.name)).sort((a,b)=>a.ts-b.ts || b.dur-a.dur)){
      const duration=Math.max(0,Math.min(e.ts+e.dur,mark.ts+result.prepareMs*1000)-Math.max(e.ts,end));
      gcMs+=duration/1000;
      if(duration>16000)gcOver16++;
      end=Math.max(end,e.ts+e.dur);
    }
    for(const g of result.gaps)g.gc=gc.find(e=>e.at<g.to && e.at+e.ms>g.from);
    console.log("TRACE_RESULT",JSON.stringify({pass,shape,rule,builder,gcMs,gcOver16,frames:result.frames,ms:result.prepareMs,gaps:result.gaps.slice(0,3),gc:gc[0]}));
    assert.deepEqual(errors, []);
    if (cooperative) {
      assert.deepEqual(result.phases, [
        "validating",
        "evaluating",
        "indexing",
        "finalizing",
      ]);
      if (n === 1000000)
        assert.ok(result.frames >= 3, "No sustained frames during startup");
      assert.equal(result.checked, result.expected);
    }
    console.log(
      cooperative ? "TRACED_FRAME_RESULT" : "FRAME_RESULT",
      JSON.stringify({
        ...result,
        pass,
        heapMiB: Math.round(heap.usedSize / 2 ** 20),
        version: browser.version(),
      }),
    );
  } finally {
    await browser.close();
  }
}
