import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { build } from "vite";

const workloads = new Map();
for (const cells of [100_000, 1_000_000]) {
  for (const kind of ["miss", "last", "all", "long", "format", "revision"])
    workloads.set((cells === 100_000 ? "100k-" : "1m-") + kind, {
      cells,
      kind,
    });
}

function verify({ cells, kind }, sample) {
  const totals = {
    miss: 0,
    last: 1,
    all: cells,
    long: cells,
    format: cells / 2,
    revision: cells - 10,
  };
  const total = totals[kind];
  function address(ordinal) {
    const index =
      kind === "last"
        ? cells - 1
        : kind === "format"
          ? 2 * (ordinal - 1)
          : kind === "revision"
            ? 10 + ordinal - 1
            : ordinal - 1;
    const rank = Math.floor(index / 10);
    return { rowId: rank, rank, columnId: "c" + (index % 10), ordinal };
  }
  const first = total ? address(1) : null;
  assert.equal(sample.total, total);
  assert.deepEqual(sample.first, first);
  assert.deepEqual(sample.current, first);
  assert.equal(sample.firstMs !== null, total > 0);
  assert(Number.isFinite(sample.countMs));
  if (total)
    assert(Number.isFinite(sample.firstMs) && sample.firstMs <= sample.countMs);
  assert.equal(sample.reads, cells);
  assert.equal(sample.outOfOrder, 0);
  assert.equal(sample.denied, 0);
  assert.equal(sample.stale, 0);
  assert.equal(sample.cancelledReads, kind === "revision" ? 1 : 0);
  assert.equal(sample.marks, Math.min(total, kind === "format" ? 100 : 200));
  assert.equal(sample.paintReads, 200);
  assert(Number.isFinite(sample.retainedBytes));
  assert(sample.commands >= 20 + sample.visits.length && sample.slices > 0);
  assert(Number.isFinite(sample.p95LaunchCommand));
  assert(Number.isFinite(sample.p95Command));
  assert(Number.isFinite(sample.maxSlice));
  if (total > 1) {
    const cycle = [total, total - 1, total, 1];
    assert.deepEqual(
      sample.visits,
      Array.from({ length: 24 }, (_, i) => address(cycle[i % 4])),
    );
    assert.equal(sample.wrapped, 1);
    assert(
      sample.stepReads > 0 && sample.stepReads <= 24 * Math.ceil(cells / 4096),
    );
    assert(Number.isFinite(sample.p95Step));
    assert(Number.isFinite(sample.p95StepCommand));
  } else {
    assert.deepEqual(sample.visits, []);
    assert.equal(sample.stepReads, 0);
    assert.equal(sample.p95Step, null);
  }
}

const args = process.argv.slice(2);
const strict = !args.includes("--correctness-only");
const names = args.filter((arg) => arg !== "--correctness-only");
for (const name of names)
  assert(workloads.has(name), "Unknown workload " + name);

const [{ output }] = await build({
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  configFile: false,
  logLevel: "error",
  build: {
    write: false,
    lib: { entry: "scripts/bench-find-browser.mjs", formats: ["es"] },
  },
});
const browser = await chromium.launch({
  args: ["--enable-precise-memory-info", "--js-flags=--expose-gc"],
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("http://localhost/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><body></body>",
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
    "find",
    browser.version(),
    strict ? "strict" : "correctness-only",
  );
  const failures = [];
  for (const name of names.length ? names : workloads.keys()) {
    const workload = workloads.get(name);
    const sample = await page.evaluate(
      (input) => globalThis.profile(input),
      workload,
    );
    assert.deepEqual(errors, [], name);
    verify(workload, sample);
    console.log(
      "find",
      name,
      JSON.stringify({ ...sample, visits: sample.visits.length }),
    );
    if (
      Math.max(
        sample.p95Command,
        sample.p95LaunchCommand,
        sample.p95StepCommand ?? 0,
        sample.maxSlice,
      ) > 8
    )
      failures.push(name);
  }
  if (strict) assert.deepEqual(failures, [], "Find exceeded 8 ms");
} finally {
  await browser.close();
}
