// Instrument only the disposable generated bundle. Fail on build drift.
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const path = "packages/core/dist/index.mjs";
let code = readFileSync(path, "utf8");
assert(!code.includes("globalThis.__mark"));
function patch(site, replacement) {
  assert.equal(code.split(site).length, 2, site);
  code = code.replace(site, replacement);
}
function mark(site, name) {
  patch(site, 'globalThis.__mark("' + name + '"); ' + site);
}
mark("const initialStore = buildRowStore({", "store");
mark(
  "const initialExpansion = createExpansionRoot(options.initialExpansion);",
  "stored",
);
mark("const initialVisible = createVisibleIndex(", "index");
mark("let root = Object.freeze({", "indexed");
const gate =
  "if (((options === null || options === void 0 ? void 0 : options.quickFilterEnabled) ||";
patch(gate, gate.replace("if ((", "if ((globalThis.__draft || "));
mark("for (const record of records) draft.insert(record);", "insert");
mark("while (!draft.sealStep());", "seal");
mark("return attachGroupIndex(rows, createGroupIndex(records,", "persistent");
writeFileSync(path, code);
