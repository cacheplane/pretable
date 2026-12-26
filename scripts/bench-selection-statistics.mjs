import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { build } from "vite";

function values(n, first = 1) {
  const sum = (n * (n + 1)) / 2 + n * (first - 1);
  return {
    kind: "values",
    columnId: "amount",
    cells: n,
    numbers: n,
    sum,
    average: sum / n,
    min: first,
    max: first + n - 1,
  };
}

const workloads = {
  "100k": { result: values(100_000), reads: 100_000 },
  "1m": { result: values(1_000_000), reads: 1_000_000 },
  mixed: {
    result: {
      kind: "counts",
      reason: "multiple-columns",
      cells: 640_000,
      numbers: 256_000,
    },
    reads: 320_000,
  },
  overlaps: { result: values(100_000), reads: 100_000 },
  denied: { result: { kind: "unavailable" }, reads: 0 },
  drag: { result: values(50_000), reads: 50_000, cancellations: 19 },
  revision: {
    result: values(100_000, 2),
    cancellations: 1,
    reads: 100_000,
  },
};

const args = process.argv.slice(2);
const strict = !args.includes("--correctness-only");
const names = args.filter((arg) => arg !== "--correctness-only");
assert(
  names.every((name) => Object.hasOwn(workloads, name)),
  "Unknown workload",
);

const [{ output }] = await build({
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  configFile: false,
  logLevel: "error",
  build: {
    write: false,
    lib: {
      entry: "scripts/bench-selection-statistics-browser.mjs",
      formats: ["es"],
    },
  },
});
const browser = await chromium.launch({
  args: ["--enable-precise-memory-info", "--js-flags=--expose-gc"],
});
try {
  const page = await browser.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  // Isolate the page for sub-millisecond performance.now() resolution.
  await page.route("http://localhost/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html>",
      headers: {
        "cross-origin-opener-policy": "same-origin",
        "cross-origin-embedder-policy": "require-corp",
      },
    }),
  );
  await page.goto("http://localhost/");
  await page.addScriptTag({
    type: "module",
    content: output.find((chunk) => chunk.isEntry).code,
  });
  console.log(
    "selection-statistics",
    browser.version(),
    strict ? "strict" : "correctness-only",
  );
  const failures = [];
  for (const name of names.length ? names : Object.keys(workloads)) {
    const sample = await page.evaluate(
      (name) => globalThis.profile(name),
      name,
    );
    assert.deepEqual(pageErrors, [], `Uncaught browser errors in ${name}`);
    console.log("selection-statistics", name, JSON.stringify(sample));
    const expected = workloads[name];
    assert.deepEqual(sample.result, expected.result, name);
    assert.equal(sample.reads, expected.reads, name);
    assert.equal(sample.textReads, 0, name);
    assert.equal(sample.stale, 0, name);
    assert(sample.commands >= 20 && sample.slices > 0, name);
    assert.equal(sample.cancellations, expected.cancellations ?? 0, name);
    assert.equal(
      sample.cancelledReads > 0,
      Boolean(expected.cancellations),
      name,
    );
    assert(
      Number.isFinite(sample.peakRetainedBytes) &&
        Number.isFinite(sample.retainedBytes),
      name,
    );
    if (!(sample.p95Command <= 8 && sample.maxSlice <= 8)) failures.push(name);
  }
  if (strict)
    assert.deepEqual(failures, [], "Selection statistics exceeded 8 ms");
} finally {
  await browser.close();
}
