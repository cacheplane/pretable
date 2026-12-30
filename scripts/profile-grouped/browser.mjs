import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { build } from "vite";
const [shape, owner, size] = process.argv.slice(2);
const n = Number(size);
const [{ output }] = await build({
  configFile: false,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  logLevel: "error",
  build: {
    write: false,
    lib: { entry: "scripts/profile-grouped/frame.mjs", formats: ["es"] },
  },
});
const cases = (shape === "flat" ? ["baseline"] : ["baseline", "draft"]).flatMap(
  (builder) => [false, true].map((rule) => ({ builder, rule })),
);
for (const pass of n < 1000000 ? [1] : [1, 2]) {
  for (const pair of pass === 1 ? cases : cases.toReversed()) {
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
        ...pair,
      });
      const heap = await cdp.send("Runtime.getHeapUsage");
      assert.deepEqual(errors, []);
      console.log(
        "FRAME_RESULT",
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
}
