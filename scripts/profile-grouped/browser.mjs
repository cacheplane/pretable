import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { build } from "vite";
const [shape, owner, size, mode] = process.argv.slice(2);
const cooperative = mode === "prepare";
if (cooperative) {
  assert.equal(owner, "model");
  assert.equal(process.env.VERSION, "candidate");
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
    const result = await page.evaluate((args) => globalThis.cold(args), {
      shape,
      owner,
      n,
      cooperative,
      ...pair,
    });
    const heap = await cdp.send("Runtime.getHeapUsage");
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
      cooperative ? "PREP_FRAME_RESULT" : "FRAME_RESULT",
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
