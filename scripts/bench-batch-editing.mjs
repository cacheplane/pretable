// Run after building @pretable/react and its dependencies with Node 24.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chromium } from "@playwright/test";
import { build } from "vite";

const diagnostic = process.argv.includes("--correctness-only");
const failed = [];
for (const size of [10002, 100000, 1000000]) {
  for (const layout of ["flat", "nested"]) {
    for (const owner of ["rows", "model"]) {
      const args = [String(size), layout, owner];
      const child = spawnSync(
        process.execPath,
        [
          "--max-old-space-size=8192",
          "--expose-gc",
          "--import",
          "tsx",
          "scripts/bench-batch-editing-commands.mjs",
          ...args,
          ...(diagnostic ? ["--correctness-only"] : []),
        ],
        { stdio: "inherit" },
      );
      if (child.status !== 0) failed.push(args.join(" "));
    }
  }
}

const [{ output }] = await build({
  configFile: false,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  logLevel: "error",
  build: {
    write: false,
    lib: { entry: "scripts/bench-batch-editing-frame.mjs", formats: ["es"] },
  },
});
const browser = await chromium.launch();
try {
  for (const owner of ["model", "rows"]) {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addStyleTag({
      content: output.find((c) => c.fileName.endsWith(".css")).source,
    });
    await page.addScriptTag({
      type: "module",
      content: output.find((c) => c.isEntry).code,
    });
    await page.waitForFunction(
      () => typeof globalThis.batchFrame === "function",
    );
    const frames = await page.evaluate(
      ([type, count]) => globalThis.batchFrame(type, count),
      [owner, diagnostic ? 2 : 10],
    );
    assert.deepEqual(errors, []);
    assert.equal(frames.length, diagnostic ? 2 : 10);
    for (const frame of frames) {
      assert(
        frame.validation >= 19 && frame.host >= (owner === "rows" ? 19 : 0),
      );
      assert(frame.elapsed >= frame.validation + frame.host);
    }
    console.log("Chromium", owner, JSON.stringify(frames));
    await page.close();
  }
} finally {
  await browser.close();
}
assert.deepEqual(failed, []);
