import { afterEach, describe, expect, test } from "vitest";
import fs from "node:fs";
import path from "node:path";

const TOKENS = [
  "pretable-bg-grid",
  "pretable-bg-grid-alt",
  "pretable-bg-header",
  "pretable-bg-pinned",
  "pretable-bg-group-row",
  "pretable-bg-toolbar",
  "pretable-bg-tooltip",
  "pretable-text-cell",
  "pretable-text-header",
  "pretable-text-dim",
  "pretable-rule",
  "pretable-rule-strong",
  "pretable-rule-header",
  "pretable-control-border",
  "pretable-frame",
  "pretable-rule-vertical",
  "pretable-rule-width",
  "pretable-radius-frame",
  "pretable-radius",
  "pretable-radius-control",
  "pretable-bg-hover",
  "pretable-bg-selected",
  "pretable-text-selected",
  "pretable-focus-ring",
  "pretable-find-outline",
  "pretable-find-match",
  "pretable-find-current",
  "pretable-find-current-text",
  "pretable-accent",
  "pretable-row-height",
  "pretable-header-height",
  "pretable-group-panel-height",
  "pretable-cell-padding-x",
  "pretable-cell-padding-y",
  "pretable-font-size-cell",
  "pretable-font-size-header",
  "pretable-group-indent",
  "pretable-font-sans",
  "pretable-font-mono",
  "pretable-selection-bg",
  "pretable-checkbox-bg",
  "pretable-checkbox-border",
  "pretable-checkbox-checked-bg",
  "pretable-checkbox-checked-fg",
  "pretable-resize-handle",
  "pretable-resize-handle-hover",
  "pretable-reorder-ghost-bg",
  "pretable-reorder-drop-indicator",
  "pretable-shadow-overlay",
  "pretable-shadow-card",
  "pretable-shadow-header",
  "pretable-seam-color",
  "pretable-edit-bg",
  "pretable-text-error",
  "pretable-icon-size",
  "pretable-positive",
  "pretable-negative",
  "pretable-warning",
  "pretable-info",
];

/**
 * The tokens @pretable/react parses in JS as pixel numbers. `useResolvedPx`
 * matches `^<number>px$` and silently falls back on anything else, so one of
 * these resolving to a non-px value does not throw — it quietly renders every
 * theme at the hard-coded fallback.
 */
const HEIGHT_TOKENS = [
  "--pretable-row-height",
  "--pretable-header-height",
  "--pretable-group-panel-height",
];

const THEMES_DIR = path.resolve(__dirname, "../../themes");
/**
 * Every theme this package ships. One list, so a theme added tomorrow inherits
 * every guard below rather than only the ones whose inline copy was updated.
 */
const THEME_FILES = ["excel.css", "material.css", "pretable.css"];
const GRID_CSS = path.resolve(__dirname, "../../grid.css");

/**
 * `--pretable-*` custom properties that are NOT theme tokens: @pretable/react
 * writes them per element as render state, so they resolve on the element and
 * are absent from `:root` by design. A theme must not define them — doing so
 * would imply they are themeable.
 *
 * - `--pretable-group-depth`: a row's grouping depth, set inline on group cells
 *   and once on the scroll content for leaf rows.
 * - `--pretable-pinned-left-edge` / `--pretable-pinned-right-edge`: where each
 *   frozen edge falls in viewport-x, published on the scroll viewport so the
 *   seam can be drawn as one gradient per plane instead of a shadow per cell.
 *   Layout math, not skin: a theme colours the seam through
 *   `--pretable-seam-color` and has no business moving it off its column.
 * - `--pretable-column-width`: a column's drawn width, set on its header cell
 *   and header overlays so the buttons of an end-aligned column can reach the
 *   leading edge from their anchor on the trailing one.
 * - `--pretable-popover-space`: the height available to a popover that opened
 *   upward, set on that popover.
 */
const RUNTIME_VARS = new Set([
  "--pretable-group-depth",
  "--pretable-pinned-left-edge",
  "--pretable-pinned-right-edge",
  "--pretable-column-width",
  "--pretable-popover-space",
]);

/**
 * `--pretable-*` custom properties grid.css DECLARES on an element and then
 * reads back. The header overlays and header cells own these
 * measurements. The coarse-pointer media query adjusts touch spacing.
 *
 * - `--pretable-header-resize-slot`: how far back from a column's trailing edge
 *   the resize strip starts. @pretable/react writes it as the strip's inline
 *   `left`, and the rule here derives the strip's WIDTH from the same value so
 *   a themed offset cannot detach the strip from the edge it hugs.
 * - `--pretable-header-funnel-slot` / `--pretable-header-menu-slot`: the same
 *   for the two buttons, built from `-target-width`, `-target-gap` and
 *   `-target-grow`, which a coarse pointer and a narrow column change. The
 *   `-first-slot`, `-slot-shift`, `-control-space`, `-controls-shown`,
 *   `-target-slack`, `-trailing-space`, `-missing-rule`, `-leading-padding`,
 *   `-trailing-padding`, `-arrow-width`, `-arrow-min` and `-label-wrap` names
 *   work out where the pair goes on an end-aligned column and what a label and
 *   its arrow give up for it.
 *
 * Exempting a name from the `:root` check does NOT exempt it from resolving:
 * the loop below demands grid.css declare each of these itself, so a typo'd or
 * never-declared token still fails.
 */
const ELEMENT_SCOPED_VARS = new Set([
  "--pretable-header-resize-slot",
  "--pretable-header-funnel-slot",
  "--pretable-header-menu-slot",
  "--pretable-header-first-slot",
  "--pretable-header-slot-shift",
  "--pretable-header-control-space",
  "--pretable-header-controls-shown",
  "--pretable-header-label-wrap",
  "--pretable-header-target-grow",
  "--pretable-header-target-width",
  "--pretable-header-target-gap",
  "--pretable-header-target-slack",
  "--pretable-header-trailing-space",
  "--pretable-header-missing-rule",
  "--pretable-header-leading-padding",
  "--pretable-header-arrow-width",
  "--pretable-header-arrow-min",
  "--pretable-header-trailing-padding",
]);

function loadCSS(absolutePath: string): () => void {
  const css = fs.readFileSync(absolutePath, "utf8");
  const style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);
  return () => {
    document.head.removeChild(style);
  };
}

afterEach(() => {
  document.documentElement.removeAttribute("data-density");
  document.documentElement.removeAttribute("data-theme");
});

describe("token contract", () => {
  for (const themeFile of THEME_FILES) {
    test(`${themeFile} defines every public token at :root`, () => {
      const cleanup = loadCSS(path.join(THEMES_DIR, themeFile));
      const computed = getComputedStyle(document.documentElement);
      for (const token of TOKENS) {
        expect(
          computed.getPropertyValue(`--${token}`).trim(),
          `${themeFile}: --${token} is empty`,
        ).not.toBe("");
      }
      cleanup();
    });

    test(`${themeFile} resolves all density tiers to <number>px`, () => {
      const cleanup = loadCSS(path.join(THEMES_DIR, themeFile));
      for (const density of ["compact", "standard", "spacious"]) {
        document.documentElement.setAttribute("data-density", density);
        const computed = getComputedStyle(document.documentElement);
        for (const token of HEIGHT_TOKENS) {
          expect(
            computed.getPropertyValue(token).trim(),
            `${themeFile} @ ${density}: ${token} not <number>px`,
          ).toMatch(/^\d+(\.\d+)?px$/);
        }
      }
      cleanup();
    });

    test(`${themeFile} grows every height token from tier to tier`, () => {
      // The test above cannot catch a token that a tier FORGOT: custom
      // properties inherit, so a missing `[data-density="spacious"]` value
      // silently resolves to the `:root` tier's and still reads as `<n>px`.
      // Measured — deleting one tier's --pretable-group-panel-height left the
      // suite green until this test existed. Strict growth is the invariant
      // that distinguishes "this tier declares it" from "this tier inherited
      // whatever the default tier said".
      const cleanup = loadCSS(path.join(THEMES_DIR, themeFile));
      for (const token of HEIGHT_TOKENS) {
        const heights = ["compact", "standard", "spacious"].map((density) => {
          document.documentElement.setAttribute("data-density", density);
          return parseFloat(
            getComputedStyle(document.documentElement).getPropertyValue(token),
          );
        });
        expect(
          heights[1],
          `${themeFile}: ${token} standard (${heights[1]}) is not taller than compact (${heights[0]})`,
        ).toBeGreaterThan(heights[0]);
        expect(
          heights[2],
          `${themeFile}: ${token} spacious (${heights[2]}) is not taller than standard (${heights[1]})`,
        ).toBeGreaterThan(heights[1]);
      }
      cleanup();
    });
  }

  test("every theme declares color-scheme, in each mode it ships", () => {
    // The browser paints scrollbars and native controls — the filter dialog's
    // operator select and its popup list — from color-scheme, not from any
    // token. A dark theme without it leaves light scrollbars inside a dark
    // grid, and that is the one part of the surface a theme cannot reach with
    // a custom property.
    for (const themeFile of THEME_FILES) {
      const css = fs
        .readFileSync(path.join(THEMES_DIR, themeFile), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "");
      const root = css.match(/:root\s*\{([\s\S]*?)\n\}/)?.[1];
      expect(root, `${themeFile} has no :root block`).toBeDefined();
      expect(root, `${themeFile} :root declares no color-scheme`).toMatch(
        /color-scheme:\s*(light|dark|light dark)/,
      );
      const dark = css.match(/\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/)?.[1];
      if (dark !== undefined) {
        expect(
          dark,
          `${themeFile} ships a dark block that never switches color-scheme`,
        ).toMatch(/color-scheme:\s*dark/);
      }
    }
  });

  test("material.css resolves dark mode (color override fires)", () => {
    const cleanup = loadCSS(path.join(THEMES_DIR, "material.css"));
    const lightBg = getComputedStyle(document.documentElement)
      .getPropertyValue("--pretable-bg-grid")
      .trim();
    document.documentElement.setAttribute("data-theme", "dark");
    const darkBg = getComputedStyle(document.documentElement)
      .getPropertyValue("--pretable-bg-grid")
      .trim();
    expect(
      darkBg,
      "material dark mode did not override --pretable-bg-grid",
    ).not.toBe(lightBg);
    cleanup();
  });

  test("pretable.css resolves dark mode (color override fires)", () => {
    // Assert on --pretable-bg-grid specifically: it is a literal in both the
    // light and dark blocks. jsdom does not substitute var(), so a token
    // declared as `var(--pretable-bg-grid)` would compare the identical
    // literal string "var(--pretable-bg-grid)" in both modes and fail for a
    // reason that has nothing to do with the theme.
    const cleanup = loadCSS(path.join(THEMES_DIR, "pretable.css"));
    const lightBg = getComputedStyle(document.documentElement)
      .getPropertyValue("--pretable-bg-grid")
      .trim();
    document.documentElement.setAttribute("data-theme", "dark");
    const darkBg = getComputedStyle(document.documentElement)
      .getPropertyValue("--pretable-bg-grid")
      .trim();
    expect(
      darkBg,
      "pretable dark mode did not override --pretable-bg-grid",
    ).not.toBe(lightBg);
    cleanup();
  });

  /**
   * jsdom does not substitute var(), so a token declared as
   * `var(--pretable-accent)` computes to that literal string. Follow the chain
   * by hand — otherwise every check below silently passes on an unparseable
   * value, which is exactly the shape of bug this file exists to catch.
   */
  function resolveToken(name: string, depth = 0): string {
    const raw = getComputedStyle(document.documentElement)
      .getPropertyValue(name)
      .trim();
    const ref = /^var\(\s*(--[a-z-]+)\s*\)$/.exec(raw);
    if (ref && depth < 8) return resolveToken(ref[1], depth + 1);
    return raw;
  }

  function relativeLuminance(hex: string): number {
    const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex);
    if (!m) throw new Error(`not a hex color: "${hex}"`);
    // #abc and #aabbcc are the same color; both spellings ship in these files.
    const full =
      m[1].length === 3
        ? m[1]
            .split("")
            .map((c) => c + c)
            .join("")
        : m[1];
    const channels = [0, 2, 4].map((i) => {
      const srgb = parseInt(full.slice(i, i + 2), 16) / 255;
      return srgb <= 0.03928
        ? srgb / 12.92
        : Math.pow((srgb + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  }

  function contrastRatio(a: string, b: string): number {
    const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort(
      (x, y) => y - x,
    );
    return (hi + 0.05) / (lo + 0.05);
  }

  for (const themeFile of THEME_FILES) {
    for (const mode of ["light", "dark"] as const) {
      test(`${themeFile}: Find highlights keep text and outlines legible (${mode})`, () => {
        const cleanup = loadCSS(path.join(THEMES_DIR, themeFile));
        if (mode === "dark") {
          document.documentElement.setAttribute("data-theme", "dark");
        }
        try {
          const match = resolveToken("--pretable-find-match");
          const outline = resolveToken("--pretable-find-outline");
          expect(
            contrastRatio(resolveToken("--pretable-text-cell"), match),
          ).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(outline, match)).toBeGreaterThanOrEqual(3);
          expect(
            contrastRatio(outline, resolveToken("--pretable-bg-grid")),
          ).toBeGreaterThanOrEqual(3);
          expect(
            contrastRatio(
              resolveToken("--pretable-find-current-text"),
              resolveToken("--pretable-find-current"),
            ),
          ).toBeGreaterThanOrEqual(4.5);
        } finally {
          cleanup();
        }
      });

      test(`${themeFile}: the checkbox mark is legible on its own fill (${mode})`, () => {
        // WCAG 1.4.11 puts a 3:1 floor on graphical objects, and the check mark
        // is the entire signal that a row is selected — at 1.7:1 a user sees a
        // filled blue box and has to infer the rest.
        //
        // This is a live regression class, not a hypothetical: every theme
        // aliases --pretable-checkbox-checked-bg to --pretable-accent, so a
        // dark block that moves the accent (Material's goes from #0061a4 to a
        // pale #9ecaff, per M3) silently drags the fill out from under a mark
        // whose color was written as a literal #fff in the light block and
        // inherited unchanged. Only pretable.css originally paired the two.
        const cleanup = loadCSS(path.join(THEMES_DIR, themeFile));
        if (mode === "dark") {
          document.documentElement.setAttribute("data-theme", "dark");
        }
        const fill = resolveToken("--pretable-checkbox-checked-bg");
        const mark = resolveToken("--pretable-checkbox-checked-fg");
        const ratio = contrastRatio(fill, mark);
        expect(
          ratio,
          `${themeFile} ${mode}: check mark ${mark} on fill ${fill} is ${ratio.toFixed(2)}:1, under the 3:1 floor`,
        ).toBeGreaterThanOrEqual(3);
        cleanup();
      });
    }
  }

  describe("pretable.css is frameless and neutral", () => {
    // The literals the 2026-09-16 frameless spec chose. Pinned so a later
    // "small tweak" cannot quietly bring the frame back.
    const LIGHT: Record<string, string> = {
      "--pretable-frame": "0",
      // Not a colour, so the dark block does not restate it; pinned once.
      "--pretable-radius-frame": "0",
      "--pretable-shadow-card": "none",
      "--pretable-bg-header": "#f7f7f9",
      "--pretable-bg-toolbar": "#f7f7f9",
      "--pretable-bg-group-row": "#fafafb",
      "--pretable-text-header": "#6b6b76",
      "--pretable-rule": "#ececf0",
      "--pretable-rule-header": "#e6e6eb",
      "--pretable-rule-strong": "#c2c2cb",
      "--pretable-control-border": "#82828d",
      "--pretable-checkbox-border": "#82828d",
      "--pretable-selection-bg": "rgba(37, 84, 207, 0.07)",
    };
    const DARK: Record<string, string> = {
      "--pretable-frame": "0",
      "--pretable-shadow-card": "none",
      "--pretable-bg-header": "#1a1a20",
      "--pretable-bg-toolbar": "#1a1a20",
      "--pretable-bg-group-row": "#17171c",
      "--pretable-text-header": "#8f8f9c",
      "--pretable-rule": "#25252c",
      "--pretable-rule-header": "#2a2a32",
      "--pretable-rule-strong": "#3a3a44",
      "--pretable-control-border": "#7a7a88",
      "--pretable-checkbox-border": "#7a7a88",
      "--pretable-selection-bg": "rgba(138, 176, 255, 0.12)",
    };
    // [foreground token, background token, minimum ratio]. Header ink is
    // text: 4.5:1 on the rail it sits on. The checkbox border is an
    // affordance: 3:1 on the paper AND on the rail, because the select-all
    // box sits on the header.
    const FLOORS: ReadonlyArray<[string, string, number]> = [
      ["--pretable-text-header", "--pretable-bg-header", 4.5],
      ["--pretable-checkbox-border", "--pretable-bg-grid", 3],
      ["--pretable-checkbox-border", "--pretable-bg-header", 3],
    ];

    for (const [mode, expected] of [
      ["light", LIGHT],
      ["dark", DARK],
    ] as const) {
      test(`literals (${mode})`, () => {
        const cleanup = loadCSS(path.join(THEMES_DIR, "pretable.css"));
        if (mode === "dark") {
          document.documentElement.setAttribute("data-theme", "dark");
        }
        try {
          const computed = getComputedStyle(document.documentElement);
          // jsdom's CSSOM re-serialises rgba() without its spaces, so compare
          // the two spellings with whitespace removed; the literal is still
          // pinned to the digit, and the only whitespace in any pinned literal
          // is inside rgba(...), so squashing cannot mask a real difference.
          const squash = (v: string) => v.replace(/\s+/g, "");
          for (const [token, value] of Object.entries(expected)) {
            expect(squash(computed.getPropertyValue(token)), token).toBe(
              squash(value),
            );
          }
          expect(
            computed.getPropertyValue("--pretable-shadow-header").trim(),
            "the scrolled seam must exist in the house theme",
          ).not.toBe("none");
        } finally {
          cleanup();
        }
      });

      test(`contrast floors (${mode})`, () => {
        const cleanup = loadCSS(path.join(THEMES_DIR, "pretable.css"));
        if (mode === "dark") {
          document.documentElement.setAttribute("data-theme", "dark");
        }
        try {
          for (const [fgToken, bgToken, min] of FLOORS) {
            const fg = resolveToken(fgToken);
            const bg = resolveToken(bgToken);
            const ratio = contrastRatio(fg, bg);
            expect(
              ratio,
              `${mode}: ${fgToken} ${fg} on ${bgToken} ${bg} is ${ratio.toFixed(2)}:1, under ${min}:1`,
            ).toBeGreaterThanOrEqual(min);
          }
        } finally {
          cleanup();
        }
      });
    }
  });

  test("grid.css actually consumes the semantic ramp", () => {
    // The reverse of every other check in this file, and the one this project
    // keeps needing: four separate times a token has been declared by all three
    // themes and read by nothing — `data-pretable-numeric`, the toolbar rules,
    // the seam, the card shadow — and two of those shipped documented as
    // working. A token with no consumer is not a feature, it is a promise the
    // stylesheet never keeps. Comments are stripped so prose mentioning a token
    // cannot satisfy this.
    const gridCss = fs
      .readFileSync(GRID_CSS, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    for (const token of [
      "--pretable-positive",
      "--pretable-negative",
      "--pretable-warning",
      "--pretable-info",
    ]) {
      expect(
        gridCss,
        `${token} is defined by every theme and read by nothing in grid.css`,
      ).toContain(`var(${token})`);
    }
  });

  test("grid.css references no --pt-color-* tokens (consolidated into --pretable-*)", () => {
    const gridCss = fs.readFileSync(GRID_CSS, "utf8");
    const stale = [...gridCss.matchAll(/var\((--pt-color-[a-z-]+)/g)].map(
      (m) => m[1],
    );
    expect(stale, `grid.css still references ${stale.join(", ")}`).toEqual([]);
  });

  for (const themeFile of THEME_FILES) {
    test(`grid.css has no unresolved var(--pretable-*) refs under ${themeFile}`, () => {
      const themeCleanup = loadCSS(path.join(THEMES_DIR, themeFile));
      // Comments stripped first, the same way every other prose-sensitive check
      // in this suite does it. Without that, a comment EXPLAINING a custom
      // property — "@pretable/react writes `left: var(--pretable-header-funnel-
      // slot)`" — reads as a reference, and the test then demands that every
      // theme define at `:root` a property that grid.css deliberately declares
      // on an element. Prose is not a reference.
      const gridCss = fs
        .readFileSync(GRID_CSS, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "");
      const refs = new Set(
        Array.from(gridCss.matchAll(/var\((--pretable-[a-z-]+)/g)).map(
          (m) => m[1],
        ),
      );
      expect(
        refs.size,
        "grid.css references zero --pretable-* vars; this is suspicious",
      ).toBeGreaterThan(0);
      const computed = getComputedStyle(document.documentElement);
      for (const ref of refs) {
        // Runtime vars are per-element state written by @pretable/react, not
        // theme tokens, so they resolve on the element and never at :root.
        // Keep this list exact rather than pattern-matching a prefix — the
        // point of the check is that a typo'd or unthemed token still fails.
        if (RUNTIME_VARS.has(ref)) continue;
        if (ELEMENT_SCOPED_VARS.has(ref)) {
          // Not "skip" — "resolves somewhere else, and prove it". grid.css has
          // to declare the property it reads back, or this arm would let a
          // misspelling through the moment it was added to the set.
          expect(
            gridCss,
            `${ref} is exempt from :root but grid.css never declares it`,
          ).toMatch(new RegExp(`\\${ref}:\\s*[^;\\s]`));
          continue;
        }
        expect(
          computed.getPropertyValue(ref).trim(),
          `grid.css references unresolved ${ref} under ${themeFile}`,
        ).not.toBe("");
      }
      themeCleanup();
    });
  }
});
