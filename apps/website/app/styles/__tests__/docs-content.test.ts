import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const read = (...path: string[]) =>
  readFileSync(join(process.cwd(), ...path), "utf8");

/** Every value a stylesheet gives a custom property, whitespace collapsed. */
const valuesOf = (css: string, name: string) =>
  [...css.matchAll(new RegExp(`${name}:([^;]+);`, "g"))].map((match) =>
    match[1].replace(/\s+/g, " ").trim(),
  );

describe("docs-content.css", () => {
  it.each(["--pretable-font-sans", "--pretable-font-mono"])(
    "restores the shipped theme's %s on docs pages",
    (name) => {
      const shipped = valuesOf(
        read("../../packages/ui/themes/pretable.css"),
        name,
      );
      expect(shipped).toHaveLength(1);
      expect(valuesOf(read("app/styles/docs-content.css"), name)).toEqual(
        shipped,
      );
    },
  );
});
