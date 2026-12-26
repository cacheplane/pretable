import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { build } from "vite";

// Bundle the private producer for profiling without exposing a public serializer.
// The dedicated worker is the exact asset shipped in the React package.
const [{ output }] = await build({
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  configFile: false,
  logLevel: "error",
  build: {
    write: false,
    lib: { entry: "scripts/bench-excel-browser.mjs", formats: ["es"] },
  },
});
const worker = await readFile("packages/react/dist/excel-worker.mjs");
const app = output.find((chunk) => chunk.isEntry).code;
const browser = await chromium.launch({
  args: ["--enable-precise-memory-info", "--js-flags=--expose-gc"],
});
try {
  const page = await browser.newPage();
  const headers = {
    "content-security-policy":
      "default-src 'none'; script-src 'self'; worker-src 'self'",
  };
  await page.route("http://localhost/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/")
      return route.fulfill({
        contentType: "text/html",
        body: '<script type="module" src="/bench.js"></script>',
        headers,
      });
    if (path === "/bench.js" || path === "/worker.js")
      return route.fulfill({
        contentType: "text/javascript",
        body: path === "/bench.js" ? app : worker,
        headers,
      });
    return route.abort();
  });
  page.on("pageerror", (error) => console.error(error));
  await page.exposeFunction("downloadWorkbook", () =>
    page.getByRole("button", { name: "Download" }).click(),
  );
  await page.goto("http://localhost/");
  console.log("Chromium", browser.version());
  const args = process.argv.slice(2);
  const workloads = ["table", "sparse", "dense", "text", "slow"];
  assert(
    args.every((name) => workloads.includes(name)),
    "Unknown workload",
  );
  let ok = true;
  for (const name of args.length ? args : workloads) {
    const result = await page.evaluate(
      (name) => globalThis.profile(name),
      name,
    );
    console.log(name, JSON.stringify(result));
    ok &&= result.maxSlice <= 8 && result.p95Command <= 8;
  }
  assert(ok, "Excel preparation exceeded 8 ms");
} finally {
  await browser.close();
}
