// The browser fixture imports compiled core. Run
// pnpm --filter '@pretable/react...' build
// before benchmarking a checkout or after changing the model.
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { build } from "vite";

const workloads = new Map();
for (const cells of [100_000, 1_000_000])
  for (const grouped of [false, true])
    workloads.set(
      (cells === 100_000 ? "100k-" : "1m-") + (grouped ? "grouped" : "flat"),
      { cells, grouped },
    );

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
    lib: { entry: "scripts/bench-quick-filter-browser.mjs", formats: ["es"] },
  },
});
const browser = await chromium.launch({
  args: ["--enable-precise-memory-info", "--js-flags=--expose-gc"],
});
try {
  const failures = [];
  console.log(
    "quick-filter",
    browser.version(),
    strict ? "strict" : "correctness-only",
  );
  for (const name of names.length ? names : workloads.keys()) {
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
    await page.exposeFunction("report", (sample) =>
      console.log("quick-filter", name, JSON.stringify(sample)),
    );
    // A blocked renderer cannot run its own timeout. Reject in Node so
    // the outer finally closes the browser even if evaluate never settles.
    const timeout = Promise.withResolvers();
    const timer = setTimeout(
      () => timeout.reject(Error("Quick Filter timed out for " + name)),
      300_000,
    );
    const result = await Promise.race([
      page.evaluate((input) => globalThis.profile(input), workloads.get(name)),
      timeout.promise,
    ]).finally(() => clearTimeout(timer));
    await page.close();
    assert.deepEqual(errors, [], name);
    console.log("quick-filter", name, JSON.stringify(result));
    assert(result.commands >= 20 && result.cancelled >= 20);
    assert(
      Number.isFinite(result.p95Command) && Number.isFinite(result.maxSlice),
    );
    assert(Number.isFinite(result.retainedBytes) && result.peakBytes > 0);
    if (Math.max(result.p95Command, result.maxSlice) > 8) failures.push(name);
  }
  if (strict) assert.deepEqual(failures, [], "Quick Filter exceeded 8 ms");
} finally {
  await browser.close();
}
