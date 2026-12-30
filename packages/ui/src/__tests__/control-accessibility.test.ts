import { describe, expect, test } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * The accessibility floors of the grid's own controls: the 3:1 boundary of a
 * field or checkbox (WCAG 1.4.11), and what a coarse pointer gets — a target it
 * can hit (WCAG 2.5.8) and field text iOS does not zoom.
 *
 * Contrast is computed from the theme files. The touch half is a source check,
 * because jsdom lays nothing out; the boxes are measured in
 * `apps/website/e2e/grid-touch-targets.spec.ts`.
 */

const UI_DIR = path.resolve(__dirname, "../..");
const read = (file: string) =>
  fs
    .readFileSync(path.join(UI_DIR, file), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "");
const gridCss = read("grid.css");

// Read from the directory, so a theme added later is held to the same floors.
const THEME_FILES = fs
  .readdirSync(path.join(UI_DIR, "themes"))
  .filter((file) => file.endsWith(".css"));

type Rgb = readonly [number, number, number];
type Tokens = ReadonlyMap<string, string>;

function declarations(css: string, selector: string): [string, string][] {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) return [];
  const body = css.slice(css.indexOf("{", at) + 1, css.indexOf("\n}", at));
  return [...body.matchAll(/(--pretable-[a-z-]+)\s*:\s*([^;]+);/g)].map((m) => [
    m[1],
    m[2].replace(/\s+/g, " ").trim(),
  ]);
}

/** Each theme in each mode it ships. A theme without a dark block has one. */
const MODES: [string, Tokens][] = THEME_FILES.flatMap((file) => {
  const css = read(`themes/${file}`);
  const light = declarations(css, "\n:root");
  const dark = declarations(css, '[data-theme="dark"]');
  const modes: [string, Tokens][] = [[`${file} light`, new Map(light)]];
  if (dark.length > 0)
    modes.push([`${file} dark`, new Map([...light, ...dark])]);
  return modes;
});

function resolve(tokens: Tokens, name: string): string {
  const raw = tokens.get(name);
  if (raw === undefined) throw new Error(`${name} is not declared`);
  return raw.replace(/var\((--pretable-[a-z-]+)\)/g, (_, ref: string) =>
    resolve(tokens, ref),
  );
}

/** Hex, rgb()/rgba(), `transparent`, and a `color-mix` of one with transparent. */
function parse(value: string): { rgb: Rgb; alpha: number } {
  if (value === "transparent") return { rgb: [0, 0, 0], alpha: 0 };
  const mix =
    /^color-mix\( ?in srgb, (.+) (\d+(?:\.\d+)?)%, transparent ?\)$/.exec(
      value,
    );
  if (mix) return { rgb: parse(mix[1]).rgb, alpha: Number(mix[2]) / 100 };
  const fn = /^rgba?\(([^)]+)\)$/.exec(value);
  if (fn) {
    const [r, g, b, a = 1] = fn[1]
      .split(/[\s,/]+/)
      .filter(Boolean)
      .map(Number);
    return { rgb: [r, g, b], alpha: a };
  }
  const hex = /^#([0-9a-f]{6})$/i.exec(value)?.[1];
  if (!hex) throw new Error(`cannot read the colour "${value}"`);
  const channel = (i: number) => parseInt(hex.slice(i, i + 2), 16);
  return { rgb: [channel(0), channel(2), channel(4)], alpha: 1 };
}

const over = (top: { rgb: Rgb; alpha: number }, ground: Rgb): Rgb =>
  [0, 1, 2].map(
    (i) => top.rgb[i] * top.alpha + ground[i] * (1 - top.alpha),
  ) as unknown as Rgb;

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The opaque planes whose rows paint a hover or selection layer. */
const ROW_SURFACES = [
  "--pretable-bg-grid",
  "--pretable-bg-grid-alt",
  "--pretable-bg-pinned",
  "--pretable-bg-group-row",
  "--pretable-bg-toolbar",
];
const LAYERS = ["--pretable-bg-hover", "--pretable-selection-bg"];
/** The other planes a field or checkbox is drawn on: the header, a popover. */
const PLAIN_SURFACES = ["--pretable-bg-header", "--pretable-bg-tooltip"];

describe("control borders clear 3:1", () => {
  test("the contrast arithmetic is right", () => {
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    // The field border this suite was written against.
    expect(contrast([236, 236, 240], [255, 255, 255])).toBeCloseTo(1.18, 2);
  });

  test("covers every shipped theme and mode", () => {
    expect(MODES.map(([name]) => name).sort()).toEqual([
      "excel.css light",
      "material.css dark",
      "material.css light",
      "pretable.css dark",
      "pretable.css light",
    ]);
  });

  for (const [name, tokens] of MODES) {
    test(`${name}`, () => {
      const colour = (token: string) => parse(resolve(tokens, token));
      const failures: string[] = [];
      const check = (border: string, ground: Rgb, where: string) => {
        const ratio = contrast(colour(border).rgb, ground);
        if (ratio < 3)
          failures.push(`${border} on ${where}: ${ratio.toFixed(2)}`);
      };
      for (const border of [
        "--pretable-control-border",
        "--pretable-checkbox-border",
      ]) {
        check(
          border,
          colour("--pretable-checkbox-bg").rgb,
          "--pretable-checkbox-bg",
        );
        for (const surface of [...PLAIN_SURFACES, ...ROW_SURFACES])
          check(border, colour(surface).rgb, surface);
        for (const surface of ROW_SURFACES)
          for (const layer of LAYERS)
            check(
              border,
              over(colour(layer), colour(surface).rgb),
              `${surface} + ${layer}`,
            );
      }
      expect(failures).toEqual([]);
    });
  }

  test("a dark block restates the border as a literal", () => {
    // An alias resolves where it is declared, so a dark block on a wrapper
    // would keep the light value.
    for (const file of THEME_FILES) {
      const css = read(`themes/${file}`);
      for (const selector of ["\n:root", '[data-theme="dark"]']) {
        const block = new Map(declarations(css, selector));
        if (block.size === 0) continue;
        expect(
          block.get("--pretable-control-border"),
          `${file} ${selector}`,
        ).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }
  });
});

/** Flat `selector { body }` pairs. grid.css nests one level. */
const rules = (css: string) =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selector: m[1].trim(),
    body: m[2],
  }));

describe("fields draw --pretable-control-border", () => {
  test.each([
    ["select", ":where([data-pretable-select])"],
    ["text input", ":where([data-pretable-text-input])"],
    ["textarea", ":where([data-pretable-textarea])"],
    ["filter join", ":where(button[data-pretable-filter-join])"],
    ["find field", ":where([data-pretable-find-field])"],
    ["pivot select", ":where([data-pretable-pivot] select)"],
    ["Excel file name", ":where(.pt-excel-field div)"],
  ])("%s", (_name, selector) => {
    const body = rules(gridCss)
      .filter((rule) => rule.selector.endsWith(selector))
      .map((rule) => rule.body)
      .join("");
    expect(body).toMatch(
      /border(-color)?:[^;]*var\(--pretable-control-border, var\(--pretable-rule\)\)/,
    );
  });

  test("a theme older than the token still draws a border", () => {
    // Without a fallback the whole `border` shorthand is invalid, and the
    // field has no edge at all. The row rule is what these fields drew before.
    const reads = [
      ...gridCss.matchAll(/var\(\s*--pretable-control-border\s*([,)])/g),
    ];
    expect(reads.length).toBeGreaterThan(0);
    for (const read of reads) expect(read[1]).toBe(",");
  });

  test("the row hairline is only ever the fallback", () => {
    for (const { selector, body } of rules(gridCss)) {
      if (!/text-input|textarea|data-pretable-select\]/.test(selector))
        continue;
      expect(body, selector).not.toMatch(
        /border[^;]*(?<!--pretable-control-border, )var\(--pretable-rule\)/,
      );
    }
  });
});

/** The bodies of every coarse-pointer block, comments already removed. */
const coarseRules = gridCss
  .split("@media (pointer: coarse) {")
  .slice(1)
  .flatMap((tail) => {
    const block = tail.slice(0, tail.indexOf("\n  }"));
    return rules(block);
  });

describe("coarse pointers", () => {
  test.each([
    "data-pretable-text-input",
    "data-pretable-textarea",
    "data-pretable-select",
    ".pretable-cell-editor",
  ])("%s has text of at least 16px", (name) => {
    const body = coarseRules
      .filter((rule) => rule.selector.includes(name))
      .map((rule) => rule.body)
      .join("");
    expect(body).toMatch(
      /font-size:\s*max\(16px, var\(--pretable-font-size-cell\)\)/,
    );
  });

  test.each([
    "data-pretable-group-twisty",
    "data-pretable-checkbox",
    "data-pretable-chip-remove",
    "data-pretable-tool-row-menu-button",
    "data-pretable-tool-group-remove",
    "data-pretable-filter-row-remove",
  ])("%s has a 44px hit area outside its drawn box", (name) => {
    const body = coarseRules
      .filter(
        (rule) =>
          rule.selector.includes(name) && rule.selector.endsWith("::after"),
      )
      .map((rule) => rule.body)
      .join("");
    expect(body).toMatch(/position:\s*absolute/);
    expect(body).toMatch(/width:\s*44px/);
    expect(body).toMatch(/height:\s*44px/);
  });

  test("a disabled control, or a boolean cell's checkbox, has none", () => {
    const body = coarseRules
      .filter((rule) => rule.selector.includes(":where(:disabled)::after"))
      .map((rule) => rule.body)
      .join("");
    expect(body).toMatch(/content:\s*none/);
    const enlarged = coarseRules.find(
      (rule) =>
        rule.selector.includes("[data-pretable-checkbox]:not(") &&
        rule.selector.endsWith("::after"),
    );
    expect(enlarged?.selector).toMatch(
      /:not\([^)]*\[data-pretable-bool-cell\]/,
    );
  });

  test.each([
    "data-pretable-button",
    "data-pretable-select",
    "data-pretable-text-input",
    "data-pretable-filter-join",
    "data-pretable-menu-item",
  ])("%s is at least 44px tall", (name) => {
    const body = coarseRules
      .filter((rule) => rule.selector.includes(name))
      .map((rule) => rule.body)
      .join("");
    expect(body).toMatch(/min-block-size:\s*44px/);
  });
});
