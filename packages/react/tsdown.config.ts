import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { defineConfig } from "tsdown/config";

import { publicPackageConfig } from "../../scripts/build/tsdown-config.ts";

const react = publicPackageConfig({
  alwaysBundle: [/^@pretable-internal\//],
  inputOptions: {
    transform: {
      jsx: {
        runtime: "classic",
        pragma: "createElement",
        pragmaFrag: "Fragment",
      },
    },
  },
  neverBundle: ["react", "react-dom", "@pretable/core", "@pretable/ui"],
});

const fflateRoot = dirname(
  createRequire(import.meta.url).resolve("fflate/package.json"),
);
const license = readFileSync(join(fflateRoot, "LICENSE"), "utf8");

// Independent builds keep the worker self-contained and the optional
// controller out of the default entry, including for CommonJS consumers.
export default defineConfig([
  react,
  { ...react, clean: false, entry: { excel: "src/excel/index.ts" } },
  {
    ...publicPackageConfig({
      alwaysBundle: [/^fflate(?:\/|$)/, /^@pretable-internal\//],
    }),
    clean: false,
    entry: { "excel-worker": "src/excel/worker.ts" },
    banner: { js: `/*! fflate\n${license}\n*/` },
  },
]);
