// Diagnostic only. Run in a fresh process AFTER the unchanged measured series.
// node --import tsx scripts/trace-remote-demand.mjs trace.json > probe.json
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { ModelRetention } from "../packages/core/src/remote/model-retention.ts";
import { RemoteCache } from "../packages/core/src/remote/cache.ts";

const prepare = ModelRetention.prototype.prepare;
const cachePrepare = RemoteCache.prototype.prepare;
const trace = { requests: 0, requestPlanMs: 0, nestedCachePlanMs: 0 };
let collecting = false;
let request = false;

RemoteCache.prototype.prepare = function (input) {
  if (!request) return cachePrepare.call(this, input);
  const start = performance.now();
  const result = cachePrepare.call(this, input);
  trace.nestedCachePlanMs += performance.now() - start;
  return result;
};

ModelRetention.prototype.prepare = function (input) {
  const key = input.additions?.[0]?.key;
  if (key === "viewport" && trace.windowMs === undefined && !collecting) {
    // The demand loop schedules all uncached reads synchronously. Stop at
    // its first microtask boundary, before pending reads can complete.
    collecting = true;
    const cpu = process.threadCpuUsage();
    const start = performance.now();
    queueMicrotask(() => {
      trace.windowMs = performance.now() - start;
      const { user, system } = process.threadCpuUsage(cpu);
      trace.threadMs = (user + system) / 1000;
      collecting = false;
      ModelRetention.prototype.prepare = prepare;
      RemoteCache.prototype.prepare = cachePrepare;
    });
  }
  if (!collecting || !key?.startsWith('["request",'))
    return prepare.call(this, input);
  trace.requests++;
  request = true;
  const start = performance.now();
  try {
    return prepare.call(this, input);
  } finally {
    trace.requestPlanMs += performance.now() - start;
    request = false;
  }
};

await import("./probe-remote-publication-performance.mjs");
const blockSize = Number(process.env.REMOTE_BLOCK_SIZE ?? 1000);
assert.ok(trace.windowMs > 0);
assert.equal(trace.requests, Math.ceil(5000 / blockSize) - 1);
writeFileSync(process.argv[2], JSON.stringify({ blockSize, ...trace }) + "\n");
