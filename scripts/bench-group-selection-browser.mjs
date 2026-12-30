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
      const policies = ["allowed", "denied", "scattered"];
      if (!process.argv.includes("--eligibility")) policies.unshift("legacy");
      for (const policy of policies) {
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
            ([n, mode, rule]) => globalThis.groupFrame(n, mode, rule),
            [count, ownership, policy],
          );
          const expected =
            policy === "legacy"
              ? undefined
              : policy === "denied"
                ? ["initial", "blocked"]
                : [
                    "initial",
                    ...(policy === "scattered"
                      ? ["cancel", "group"]
                      : ["header"]),
                    "leaf",
                    "complete",
                    "replace",
                    ...(policy === "scattered"
                      ? ["hold", "release", "filter"]
                      : []),
                    "clear",
                  ];
          if (expected)
            assert.deepEqual(
              samples.map((sample) => sample.action),
              expected,
            );
          else assert.equal(samples.length, 4);
          assert(
            samples.every(
              ({ action, ms, hostWait, frameExcludingHostMs }) =>
                Number.isFinite(ms) &&
                ms >= hostWait &&
                (policy === "legacy" ||
                  frameExcludingHostMs === ms - hostWait) &&
                (ownership === "rows" &&
                ![
                  "initial",
                  "cancel",
                  "blocked",
                  "hold",
                  "release",
                  "filter",
                ].includes(action)
                  ? hostWait > 0
                  : hostWait === 0),
            ),
          );
          console.log(
            "First correct frame",
            JSON.stringify({ count, ownership, policy, samples }),
          );
        } finally {
          await page.close();
          assert.deepEqual(errors, []);
        }
      }
    }
  }
} finally {
  await browser.close();
}
