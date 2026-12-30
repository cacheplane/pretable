import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { build } from "vite";

const [{ output }] = await build({
  configFile: false,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  logLevel: "error",
  build: {
    write: false,
    lib: { entry: "scripts/bench-group-selection-frame.mjs", formats: ["es"] },
  },
});
const browser = await chromium.launch({
  args: ["--js-flags=--max-old-space-size=8192"],
});
try {
  for (const count of process.argv.includes("--smoke")
    ? [10002]
    : [10002, 100000, 1000000]) {
    for (const ownership of ["rows", "model"]) {
      const page = await browser.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      try {
        await page.addStyleTag({
          content: output.find((chunk) => chunk.fileName.endsWith(".css"))
            .source,
        });
        await page.addScriptTag({
          type: "module",
          content: output.find((chunk) => chunk.isEntry).code,
        });
        await page.waitForFunction(
          () => typeof globalThis.groupFrame === "function",
        );
        const samples = await page.evaluate(
          ([n, mode]) => globalThis.groupFrame(n, mode),
          [count, ownership],
        );
        assert.equal(samples.length, 4);
        assert(
          samples.every(
            ({ ms, hostWait }) =>
              Number.isFinite(ms) &&
              ms >= hostWait &&
              (ownership === "rows" ? hostWait > 0 : hostWait === 0),
          ),
        );
        console.log(
          "First correct frame",
          JSON.stringify({ count, ownership, samples }),
        );
      } finally {
        await page.close();
        assert.deepEqual(errors, []);
      }
    }
  }
} finally {
  await browser.close();
}
