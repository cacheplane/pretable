// Build the workspace packages before measuring the newly bundled core.
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { build } from "vite";

const diagnostic = process.argv.includes("--correctness-only");
const [{ output }] = await build({
  configFile: false,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  logLevel: "error",
  build: {
    write: false,
    lib: { entry: "scripts/bench-range-editing-browser.mjs", formats: ["es"] },
  },
});
const browser = await chromium.launch({
  args: ["--enable-precise-memory-info", "--js-flags=--expose-gc"],
});
try {
  const [{ output: mounted }] = await build({
    configFile: false,
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    logLevel: "error",
    build: {
      write: false,
      lib: { entry: "scripts/bench-range-editing-frame.mjs", formats: ["es"] },
    },
  });
  const demo = await browser.newPage();
  const demoErrors = [];
  demo.on("pageerror", (error) => demoErrors.push(error.message));
  await demo.addStyleTag({
    content: mounted.find((chunk) => chunk.fileName.endsWith(".css")).source,
  });
  await demo.addScriptTag({
    type: "module",
    content: mounted.find((chunk) => chunk.isEntry).code,
  });
  await demo.waitForFunction(() => typeof globalThis.rangeFrame === "function");
  for (const operation of ["apply", "fillDown", "fillHandle"])
    for (const wait of [0, 20]) {
      const { frames, retained } = await demo.evaluate(
        ([op, ms, count]) => globalThis.rangeFrame(op, ms, count),
        [operation, wait, diagnostic ? 2 : 20],
      );
      assert.deepEqual(demoErrors, []);
      assert.equal(frames.length, diagnostic ? 2 : 20);
      assert(
        frames.every(
          (frame) => frame.elapsed >= frame.delay && frame.delay >= wait - 1,
        ),
      );
      if (operation === "fillHandle") {
        assert.equal(retained.length, 4);
        assert(retained.every((v) => Number.isFinite(v) && v > 0));
        for (const frame of frames) {
          assert(frame.releaseToReview > 0, "Missing accepted handle drop");
          assert(frame.pointerToPreview > 0, "Missing handle preview");
        }
      }
      console.log(JSON.stringify({ operation, wait, frames, retained }));
    }
  await demo.close();
  const failures = [];
  console.log(browser.version(), diagnostic ? "diagnostic" : "isolated");
  for (const operation of ["apply", "fillDown", "fillHandle"])
    for (const owner of ["model", "rows"])
      for (const grouped of [false, true]) {
        const page = await browser.newPage();
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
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
          content: output.find((c) => c.isEntry).code,
        });
        await page.waitForFunction(
          () => typeof globalThis.profile === "function",
        );
        assert.deepEqual(errors, []);
        const args = {
          operation,
          owner,
          grouped,
          size: 10002,
          counts:
            operation === "apply"
              ? [3, 8, 16, 17, 32, 50, 100, 1000, 10000]
              : [2, 16, 17],
          warmup: diagnostic ? 1 : 20,
          samples: diagnostic ? 2 : 60,
        };
        const timeout = Promise.withResolvers();
        const timer = setTimeout(
          () => timeout.reject(Error("Range edit timeout")),
          240000,
        );
        const measurements = await Promise.race([
          page.evaluate((input) => globalThis.profile(input), args),
          timeout.promise,
        ]).finally(() => clearTimeout(timer));
        console.log(JSON.stringify({ ...args, ...measurements }));
        assert.deepEqual(errors, []);
        assert(measurements.retained.every((v) => Number.isFinite(v) && v > 0));
        if (operation !== "apply")
          assert.deepEqual(
            measurements.records.map((r) => [r.n, r.mode, r.status]),
            [
              [2, "fill", "committed"],
              [16, "fill", "committed"],
              [17, "fill", "limit"],
              [16, "match", "matched"],
              [16, "staleSource", owner === "rows" ? "stale" : "conflict"],
              [16, "cancel", "cancelled"],
            ],
          );
        for (const r of measurements.records) {
          if (r.mode === "apply")
            assert.equal(r.status, r.n > 16 ? "limit" : "committed");
          if (!(Math.max(r.openP95, r.applyP95, r.commandP95, r.max) <= 8))
            failures.push({ operation, owner, grouped, ...r });
        }
        await page.close();
      }
  if (!diagnostic)
    assert.deepEqual(failures, [], "Range editing exceeded 8 ms");
} finally {
  await browser.close();
}
