import { describe, expect, test } from "vitest";
import fs from "node:fs";
import path from "node:path";

const GRID_CSS = path.resolve(__dirname, "../../grid.css");
const THEMES_DIR = path.resolve(__dirname, "../../themes");

/** grid.css with every comment removed, so a rule quoted in prose cannot
 *  satisfy a guard that is looking for the rule itself. */
const strippedCss = () =>
  fs.readFileSync(GRID_CSS, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** The flat `selector { body }` split every section guard shares. Shallow by
 *  construction — grid.css nests exactly one level (`@layer`, `@media`), and
 *  the outer at-rules fall out as selectorless noise the predicates reject. */
const rulesSelecting = (css: string, match: (selector: string) => boolean) =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => match(m[1]));

/** The `@media (forced-colors: active)` block ALONE. Slicing to EOF instead
 *  lets a rule from a later block — reduced motion, or whatever is added
 *  next — satisfy an assertion that says "under forced colours". */
const forcedColorsBlock = (css: string) => {
  const at = css.indexOf("@media (forced-colors: active)");
  if (at < 0) return "";
  const next = css.indexOf("@media", at + 1);
  return next < 0 ? css.slice(at) : css.slice(at, next);
};

/** The twelve plain push-button sites the kit rules collapsed. The first six
 *  are labelled (text in the accent), the last six are icon boxes. */
const LABELLED_BUTTON_SITES = [
  "filter-add",
  "add-group",
  "expand-all",
  "collapse-all",
  "filter-clear",
  "tool-reset",
];
const ICON_BUTTON_SITES = [
  "filter-funnel",
  "column-menu-button",
  "tool-row-menu-button",
  "chip-remove",
  "filter-row-remove",
  "tool-group-remove",
];
const PUSH_BUTTON_SITES = [...LABELLED_BUTTON_SITES, ...ICON_BUTTON_SITES];

/** The four picker sites `PretableSelect` collapses: the filter dialog's
 *  operator, the builder row's column and operator, and the grouping
 *  section's aggregate. Their site attributes have the same shape as the
 *  buttons' (`data-pretable-<site>`), so the site guard finds them the same
 *  way. */
const SELECT_SITES = [
  "filter-operator",
  "filter-row-column",
  "filter-row-operator",
  "aggregate",
];

/** The three text-field sites `PretableTextInput` collapses: the filter
 *  dialog's value field (which is really three — the plain value and the
 *  between-range min/max twins, each on its own attribute), the builder
 *  row's value field, and the tool pane's search box. */
const TEXT_INPUT_SITES = ["filter-value", "filter-row-value", "tool-search"];

/** The seven checkbox sites `PretableCheckbox` collapses: the selection
 *  column and its header select-all, the boolean cell, the tool panel's
 *  visibility toggle and its hide-grouped switch, and the two checklists
 *  (the filter dialog's set shape and the builder row's). */
const CHECKBOX_SITES = [
  "row-select",
  "row-select-all",
  "bool-cell",
  "tool-column-toggle",
  "hide-grouped",
  "filter-choice",
  "filter-row-choice",
];

/** A site is normally one attribute, `data-pretable-<site>`. The filter
 *  dialog's value field is the exception: the between-range twins are the
 *  SAME site wearing `-min`/`-max`, so a guard that looked only for
 *  `-value` would police one third of it. */
const SITE_ATTRS: Record<string, string[]> = {
  "filter-value": [
    "data-pretable-filter-value]",
    "data-pretable-filter-min]",
    "data-pretable-filter-max]",
  ],
};
/** The `]` terminator is what keeps `data-pretable-row-select]` from also
 *  matching `data-pretable-row-select-all]` and
 *  `data-pretable-row-select-cell="true"]`. */
const attrsFor = (site: string) =>
  SITE_ATTRS[site] ?? [`data-pretable-${site}]`];

/** The kit's checkbox-only ring offset, the one declaration that makes a
 *  checkbox ring OUTSIDE its box. Read by the builder checklist's guard,
 *  which cares that this is what rings its choices now — the section having
 *  dropped the identical rule it used to carry. */
const kitCheckboxRingOffset = (css: string) =>
  css.match(
    /:where\(\[data-pretable-checkbox\]:focus-visible\)\s*\{([\s\S]*?)\}/,
  )?.[1] ?? "";

/** The token names pretable.css declares — the contract a section may read
 *  from and must not add to. Same source the token contract test loads. */
const tokenContract = () => {
  const theme = fs
    .readFileSync(path.join(THEMES_DIR, "pretable.css"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  return new Set(
    [...theme.matchAll(/(--pretable-[a-z0-9-]+)\s*:/g)].map((m) => m[1]),
  );
};

describe("grid.css cascade contract", () => {
  test("the pivot dialog centres itself, and its drawer stays pinned", () => {
    // jsdom applies the cascade but lays nothing out, so this pins which
    // margin wins over a reset. The rectangles are in e2e/dialog-position.spec.ts.
    const style = document.createElement("style");
    // Every pivot-dialog margin, in source order, without the @layer and
    // :where() wrappers. The reset names `dialog` because jsdom weighs its own
    // default sheet by specificity, so a bare `*` would lose to it.
    style.textContent =
      "dialog { margin: 0 }" +
      rulesSelecting(strippedCss(), (selector) =>
        /^\s*:where\(dialog\[data-pretable-pivot[^\]]*\]\)\s*$/.test(selector),
      )
        .map(([, selector, body]) => {
          const margin = body.match(/(?:^|[;\s])(margin:[^;]+;)/)?.[1] ?? "";
          return `${selector.replace(/:where\((.*)\)/, "$1")} { ${margin} }`;
        })
        .join("\n");
    document.head.append(style);
    const margin = (kind: string) => {
      const dialog = document.createElement("dialog");
      dialog.setAttribute("data-pretable-pivot", kind);
      document.body.append(dialog);
      const value = getComputedStyle(dialog).marginLeft;
      dialog.remove();
      return value;
    };
    try {
      expect(margin("details")).toBe("auto");
      expect(margin("drawer")).toMatch(/^0(px)?$/);
    } finally {
      style.remove();
    }
  });

  test("grid.css declares @layer pretable", () => {
    const css = fs.readFileSync(GRID_CSS, "utf8");
    expect(css).toMatch(/@layer\s+pretable\s*\{/);
  });

  test("grid.css styles the cell editor, error, and pending states", () => {
    const css = fs.readFileSync(GRID_CSS, "utf8");
    expect(css).toMatch(/:where\(\.pretable-cell-editor\)/);
    expect(css).toMatch(/:where\(\[data-pretable-edit-error\]\)/);
    expect(css).toMatch(/:where\(\[data-pretable-number-editor\]\)/);
    expect(css).toMatch(/:where\(textarea\.pretable-cell-editor\)/);
    expect(css).toMatch(/data-pretable-bool-cell/);
    expect(css).toMatch(
      /:where\(\[data-pretable-bool-cell\]\[aria-invalid="true"\]\)/,
    );
    expect(css).toMatch(/var\(--pretable-edit-bg\)/);
    expect(css).toMatch(/var\(--pretable-text-error\)/);
  });

  test("pinned header cells get an opaque background, both sides", () => {
    const css = fs.readFileSync(GRID_CSS, "utf8");
    // The header row's own background sits BEHIND its cells; a transparent
    // pinned header cell lets a scrolled-under header's label read through it.
    const rule = css.match(
      /:where\(\s*\[data-pretable-header-cell\]\[data-pretable-pinned="left"\],\s*\[data-pretable-header-cell\]\[data-pretable-pinned="right"\]\s*\)\s*\{[^}]*\}/,
    );
    expect(rule?.[0], "no pinned header rule").toBeDefined();
    expect(rule?.[0]).toMatch(/background:\s*var\(--pretable-bg-header\)/);
  });

  test("pinned body cells and group rows have their own surface tokens", () => {
    // They used to borrow --pretable-bg-header, which meant a theme could not
    // restyle a frozen data column without also restyling the header strip.
    const css = fs.readFileSync(GRID_CSS, "utf8");
    const pinnedBody = css.match(
      /:where\(\s*\[data-pretable-cell\]\[data-pretable-pinned="left"\],\s*\[data-pretable-cell\]\[data-pretable-pinned="right"\]\s*\)\s*\{([\s\S]*?)\}/,
    )?.[1];
    expect(pinnedBody, "no left-pinned body rule").toBeDefined();
    expect(pinnedBody).toMatch(/background:\s*var\(--pretable-bg-pinned\)/);

    const groupRow = css.match(
      /:where\(\[data-pretable-group-row\] \[data-pretable-cell\]\)\s*\{([\s\S]*?)\}/,
    )?.[1];
    expect(groupRow, "no group-row rule").toBeDefined();
    expect(groupRow).toMatch(/background:\s*var\(--pretable-bg-group-row\)/);
  });

  test("the seam is one full-height gradient per plane, both sides", () => {
    // --pretable-seam-color had ZERO consumers once: declared by every theme
    // and read by nothing, so a theme that dropped both the vertical rule and
    // the pinned tone step had no frozen-column boundary at all. It was then
    // wired as a `box-shadow` on every pinned CELL, which cannot tile: the
    // blur has to stay inside each cell to avoid doubling into a dark band at
    // the row boundaries, so the edge faded out at every one of them and read
    // as a dashed line. A gradient has no falloff along its own axis, so one
    // box per plane is uniform for that plane's whole height.
    const css = strippedCss();

    // Both sides, and each side reaching BOTH planes — a seam that covers the
    // body but not the sticky header is the gap this replaced. Matched on the
    // rule that carries THAT SIDE's gradient, never on the shared block: the
    // shared block names every plane, so reading it would let a side lose a
    // plane with the guard none the wiser (it did, until this was tightened).
    for (const [side, direction] of [
      ["left", "to right"],
      ["right", "to left"],
    ]) {
      const painting = rulesSelecting(css, () => true).filter(([, , body]) =>
        body.includes(`linear-gradient(\n      ${direction},`),
      );
      expect(
        painting.length,
        `nothing paints the ${side} seam`,
      ).toBeGreaterThan(0);
      const selectors = painting.map((m) => m[1]).join("");
      expect(selectors).toContain(`data-pretable-pinned-${side}]`);
      for (const plane of ["header-row", "scroll-content"]) {
        expect(selectors, `no ${side} seam on the ${plane} plane`).toContain(
          `data-pretable-${plane}]`,
        );
      }
    }

    // And the shared block that makes them boxes at all reaches all four.
    const shared = rulesSelecting(css, () => true).filter(([, , body]) =>
      /content:\s*""/.test(body),
    );
    const sharedSeam = shared.filter(([, selector]) =>
      selector.includes("data-pretable-pinned-"),
    );
    expect(sharedSeam.length, "no shared seam block").toBeGreaterThan(0);
    const sharedSelectors = sharedSeam.map((m) => m[1]).join("");
    for (const side of ["left", "right"]) {
      for (const plane of ["header-row", "scroll-content"]) {
        expect(
          sharedSelectors,
          `the shared seam block misses ${side}/${plane}`,
        ).toContain(`data-pretable-${plane}]`);
        expect(sharedSelectors).toContain(`data-pretable-pinned-${side}]`);
      }
    }

    const seamBodies = rulesSelecting(
      css,
      (selector) =>
        selector.includes("data-pretable-pinned-left]") ||
        selector.includes("data-pretable-pinned-right]"),
    )
      .map((m) => m[2])
      .join("");
    // Anchored by `left` on BOTH sides, exactly as the cells are: a
    // right-pinned cell is stuck by a computed left, never a `right` inset, so
    // a seam using `right` would clamp differently from the column it marks.
    expect(seamBodies).toMatch(/left:\s*var\(--pretable-pinned-left-edge\)/);
    expect(seamBodies).toMatch(
      /left:\s*calc\(var\(--pretable-pinned-right-edge\) - 8px\)/,
    );
    expect(seamBodies).not.toMatch(/\bright:/);
    // Mirrored gradients — the reason the token holds a COLOUR and not a whole
    // shadow, since one value could not be reversed.
    expect(seamBodies).toMatch(
      /linear-gradient\(\s*to right,\s*var\(--pretable-seam-color\),\s*transparent\s*\)/,
    );
    expect(seamBodies).toMatch(
      /linear-gradient\(\s*to left,\s*var\(--pretable-seam-color\),\s*transparent\s*\)/,
    );
    // Laid out before the header's in-flow pinned cells: sticky cannot pull a
    // box back, so after them a right-pinned group pushes this seam past its
    // edge. The pixels are measured in e2e/scrolled-seam.spec.ts.
    const leftSeam = rulesSelecting(
      css,
      (selector) =>
        selector.includes("data-pretable-pinned-left]") &&
        /::after\s*$/.test(selector),
    ).find((m) => m[2].includes("--pretable-pinned-left-edge"))?.[2];
    expect(leftSeam).toMatch(/order:\s*-1/);
    // Full height of its plane, and never a pointer target.
    expect(seamBodies).toMatch(/align-self:\s*stretch/);
    expect(seamBodies).toMatch(/pointer-events:\s*none/);

    // Two in-flow boxes in a BLOCK container stack vertically, which would put
    // the right-hand seam below the content instead of beside the left one.
    const planes = rulesSelecting(
      css,
      (selector) =>
        selector.includes("data-pretable-scroll-content]") &&
        !selector.includes("::"),
    );
    expect(
      planes.map((m) => m[2]).join(""),
      "the seam planes must be flex or the two seams stack",
    ).toMatch(/display:\s*flex/);

    // The seam is off the cells and must not come back: that is the shape that
    // cannot tile.
    const pinnedCellRules = rulesSelecting(
      css,
      (selector) =>
        selector.includes("data-pretable-cell][data-pretable-pinned") ||
        selector.includes("data-pretable-header-cell][data-pretable-pinned"),
    );
    expect(pinnedCellRules.length).toBeGreaterThan(0);
    for (const [, selector, body] of pinnedCellRules) {
      expect(
        body,
        `"${selector.trim()}" draws a per-cell seam, which cannot tile across rows`,
      ).not.toMatch(/box-shadow:/);
    }

    // And a frozen column must not punch a notch through a group band: the
    // pinned rules follow the group-row rule at equal specificity, so the
    // restoring rule has to come after BOTH of them.
    const pinnedLeft = css.indexOf(
      '[data-pretable-cell][data-pretable-pinned="left"]',
    );
    const restore = css.indexOf(
      "[data-pretable-group-row] [data-pretable-cell][data-pretable-pinned]",
    );
    expect(restore, "no group-row pinned restore rule").toBeGreaterThan(-1);
    expect(
      restore,
      "restore rule must follow the pinned rules",
    ).toBeGreaterThan(pinnedLeft);
  });

  test("forced colours keep selection readable, with system colours", () => {
    // Forced colours replace every author background and drop background-image
    // outright. The range fill is a translucent background-image, so an
    // eleven-cell selection came out identical to no selection at all — only
    // the focused cell was marked, and what the grid was about to copy was
    // unreadable. Measured under `forced-colors: active` before this existed:
    // selected and unselected cells both computed rgb(255,255,255) on
    // rgb(0,0,0).
    const css = strippedCss();
    const forced = forcedColorsBlock(css);
    expect(css, "no forced-colors block at all").toContain(
      "@media (forced-colors: active)",
    );

    const selection = rulesSelecting(forced, (selector) =>
      selector.includes('aria-selected="true"'),
    );
    expect(selection.length, "selection is unanswered").toBeGreaterThan(0);
    const bodies = selection.map((m) => m[2]).join("");
    // System colours, not author ones: only these are guaranteed to contrast,
    // and only these are honoured rather than forced away inside the block.
    expect(bodies).toMatch(/background-color:\s*Highlight/);
    expect(bodies).toMatch(/color:\s*HighlightText/);
    expect(bodies).not.toMatch(/var\(--pretable-/);
    // Chromium's text backplate paints an opaque rectangle behind text over a
    // background image — which a selected cell has — so the fill arrived and
    // every word in it came out a solid block. Opting out is only safe
    // BECAUSE the pair above is the system's, so the two travel together.
    expect(bodies).toMatch(/forced-color-adjust:\s*none/);

    // A disabled item forced to CanvasText is the enabled colour again.
    const disabled = rulesSelecting(
      forced,
      (selector) =>
        selector.includes("data-pretable-menu-item") &&
        selector.includes(":disabled"),
    );
    expect(disabled.length, "disabled items unanswered").toBeGreaterThan(0);
    expect(disabled.map((m) => m[2]).join("")).toMatch(/color:\s*GrayText/);
  });

  test("every animated rule is switched off under reduced motion", () => {
    // Structural, not a spot check: whatever this file animates has to appear
    // in the reduce block, so the NEXT transition added cannot ship without
    // one. A consumer cannot patch this from outside without re-implementing
    // rules they do not own.
    const css = strippedCss();
    const reduceAt = css.indexOf("@media (prefers-reduced-motion: reduce)");
    expect(reduceAt, "no reduced-motion block at all").toBeGreaterThan(-1);
    const reduce = css.slice(reduceAt);

    const animated = rulesSelecting(css.slice(0, reduceAt), () => true).filter(
      ([, , body]) => /(?:^|[;{\s])(?:transition|animation):/.test(body),
    );
    expect(
      animated.length,
      "nothing in grid.css animates; this guard has lost its subject",
    ).toBeGreaterThan(0);

    // Each animated rule is named by at least one of its own attributes.
    for (const [, selector] of animated) {
      const attrs = [...selector.matchAll(/\[(data-pretable-[a-z-]+)/g)].map(
        (m) => m[1],
      );
      expect(
        attrs.length,
        `cannot tell what "${selector.trim()}" animates`,
      ).toBeGreaterThan(0);
      expect(
        attrs.some((attr) => reduce.includes(attr)),
        `"${selector.trim()}" animates but the reduced-motion block never names it`,
      ).toBe(true);
    }
    expect(reduce).toMatch(/transition:\s*none/);
  });

  test("the kit buttons carry the shared look, the standard ring and the disabled treatment", () => {
    const css = strippedCss();
    const rules = rulesSelecting(
      css,
      (selector) =>
        selector.includes("data-pretable-button]") ||
        selector.includes("data-pretable-icon-button]"),
    );
    expect(rules.length, "no kit button rules").toBeGreaterThan(0);
    const bodies = rules.map((m) => m[2]).join("\n");

    // The shared box every push-button had per site: no border, transparent,
    // the control radius, the pointer, and the surrounding font.
    expect(bodies).toMatch(/border:\s*0/);
    expect(bodies).toMatch(/background:\s*transparent/);
    expect(bodies).toMatch(/border-radius:\s*var\(--pretable-radius-control\)/);
    expect(bodies).toMatch(/font:\s*inherit/);
    // Every declaration the site guard forbids at a site is asserted here, so
    // the two read the same list from both ends and dropping one from the kit
    // cannot go unnoticed. `position: relative` is deliberately NOT on it: it
    // stays per-site, on the three buttons that enlarge their hit area with an
    // ::after.
    expect(bodies).toMatch(/(?:^|[;{\s])cursor:\s*pointer/);
    expect(bodies).toMatch(/(?:^|[;{\s])display:\s*inline-flex/);
    expect(bodies).toMatch(/(?:^|[;{\s])align-items:\s*center/);
    expect(bodies).toMatch(/(?:^|[;{\s])justify-content:\s*center/);
    expect(bodies).toMatch(/(?:^|[;{\s])box-sizing:\s*border-box/);

    // The labelled voice and the icon box each sit on their own attribute, so
    // each is read from the rules that name only that attribute.
    const labelledOnly = rules
      .filter(
        ([, s]) =>
          s.includes("data-pretable-button]") &&
          !s.includes("data-pretable-icon-button]"),
      )
      .map((m) => m[2])
      .join("\n");
    expect(
      labelledOnly,
      "the labelled button no longer speaks in the accent",
    ).toMatch(/color:\s*var\(--pretable-accent\)/);
    const iconOnly = rules
      .filter(
        ([, s]) =>
          s.includes("data-pretable-icon-button]") &&
          !s.includes("data-pretable-button]"),
      )
      .map((m) => m[2])
      .join("\n");
    expect(iconOnly, "the icon box no longer refuses to stretch").toMatch(
      /(?:^|[;{\s])flex:\s*none/,
    );
    expect(iconOnly, "the icon box no longer zeroes its padding").toMatch(
      /(?:^|[;{\s])padding:\s*0\s*;/,
    );

    // The two labelled looks.
    const ghost = rulesSelecting(css, (s) =>
      s.includes('data-pretable-variant="ghost"]'),
    );
    expect(ghost.map((m) => m[2]).join("")).toMatch(/block-size:\s*24px/);
    const link = rulesSelecting(css, (s) =>
      s.includes('data-pretable-variant="link"]'),
    );
    expect(link.map((m) => m[2]).join("")).toMatch(/padding:\s*2px 4px/);

    // Hover never paints on a disabled control (#573).
    for (const [, selector] of rules) {
      if (selector.includes(":hover")) {
        expect(
          selector,
          `"${selector.trim()}" hovers a disabled button`,
        ).toContain(":not(:disabled)");
      }
    }
    // The standard ring, and the standard disabled ink.
    const ring = rules
      .filter(([, s]) => s.includes(":focus-visible"))
      .map((m) => m[2])
      .join("");
    expect(ring).toMatch(/outline:\s*2px solid var\(--pretable-focus-ring\)/);
    const disabled = rules
      .filter(([, s]) => s.includes(":disabled") && !s.includes(":hover"))
      .map((m) => m[2])
      .join("");
    expect(disabled).toMatch(/color:\s*var\(--pretable-text-dim\)/);
    expect(disabled).toMatch(/cursor:\s*default/);

    // And under forced colours, the system's own disabled ink.
    const forced = forcedColorsBlock(css);
    const forcedDisabled = rulesSelecting(forced, (s) =>
      s.includes("data-pretable-button]:disabled"),
    );
    expect(forcedDisabled.map((m) => m[2]).join("")).toMatch(
      /color:\s*GrayText/,
    );
  });

  test("the kit select trigger carries the field box, and the list its surface", () => {
    const css = strippedCss();
    const trigger = rulesSelecting(
      css,
      (s) =>
        s.includes("data-pretable-select]") &&
        // The caret rule is a DESCENDANT of the trigger and has its own
        // assertions below; letting it into this bucket would let its
        // declarations vouch for the trigger's.
        !s.includes("data-pretable-icon]") &&
        !s.includes("::") &&
        !s.includes(":hover") &&
        !s.includes(":focus") &&
        !s.includes(":disabled"),
    );
    expect(trigger.length, "no kit select rule").toBeGreaterThan(0);
    const body = trigger.map((m) => m[2]).join("");
    for (const decl of [
      /display:\s*inline-flex/,
      /align-items:\s*center/,
      /justify-content:\s*space-between/,
      /box-sizing:\s*border-box/,
      /border:\s*1px solid var\(--pretable-control-border, var\(--pretable-rule\)\)/,
      /border-radius:\s*var\(--pretable-radius-control\)/,
      /background:\s*var\(--pretable-bg-grid\)/,
      /color:\s*var\(--pretable-text-cell\)/,
      /font:\s*inherit/,
      /cursor:\s*pointer/,
      /text-align:\s*start/,
      // The inner spacing is the kit's too, and it is what the sites stop
      // declaring: 6px between the label and the caret, 6px inside the frame.
      /gap:\s*6px/,
      /padding-inline:\s*6px/,
    ])
      expect(body).toMatch(decl);
    // The label ellipsizes rather than widening the trigger, and the caret
    // never shrinks. Both are what makes a picker survive a long option in a
    // 264px pane, and neither is visible from the trigger rule alone.
    const label = rulesSelecting(css, (s) =>
      s.includes("data-pretable-select-label]"),
    );
    expect(label.length, "no kit select label rule").toBeGreaterThan(0);
    const labelBody = label.map((m) => m[2]).join("");
    expect(labelBody).toMatch(/text-overflow:\s*ellipsis/);
    expect(labelBody).toMatch(/min-inline-size:\s*0/);
    const caret = rulesSelecting(
      css,
      (s) =>
        s.includes("data-pretable-select]") &&
        s.includes("data-pretable-icon]"),
    );
    expect(caret.length, "no kit select caret rule").toBeGreaterThan(0);
    const caretBody = caret.map((m) => m[2]).join("");
    expect(caretBody).toMatch(/flex:\s*none/);
    expect(caretBody).toMatch(/color:\s*var\(--pretable-text-dim\)/);
    // Ring and disabled ink in the state section, like the buttons.
    const state = rulesSelecting(
      css,
      (s) =>
        s.includes("data-pretable-select]:focus-visible") ||
        s.includes("data-pretable-select]:disabled"),
    )
      .map((m) => m[2])
      .join("");
    expect(state).toMatch(/outline:\s*2px solid var\(--pretable-focus-ring\)/);
    expect(state).toMatch(/cursor:\s*default/);
    // The list: the enum editor's surface, now the kit's.
    const list = rulesSelecting(css, (s) =>
      s.includes("data-pretable-listbox]"),
    )
      .map((m) => m[2])
      .join("");
    expect(list).toMatch(
      /max-height:\s*min\(220px, var\(--pretable-popover-space, 100vh\)\)/,
    );
    expect(list).toMatch(/border:\s*1px solid var\(--pretable-rule-strong\)/);
    expect(list).toMatch(/line-height:\s*[^;]+/);
    const selectedOption = rulesSelecting(css, (s) =>
      s.includes('data-pretable-option][aria-selected="true"]'),
    )
      .map((m) => m[2])
      .join("");
    expect(selectedOption).toMatch(
      /background:\s*var\(--pretable-bg-selected\)/,
    );
    const activeOption = rulesSelecting(css, (s) =>
      s.includes("data-pretable-option][data-pretable-active]"),
    )
      .map((m) => m[2])
      .join("");
    expect(activeOption).toMatch(/background:\s*var\(--pretable-bg-hover\)/);
    // Forced colours: the selected option is the system's pair.
    const forced = forcedColorsBlock(css);
    expect(
      rulesSelecting(forced, (s) =>
        s.includes('data-pretable-option][aria-selected="true"]'),
      )
        .map((m) => m[2])
        .join(""),
    ).toMatch(/background-color:\s*Highlight/);
  });

  test("disabled options keep disabled ink after selection and never hover", () => {
    const css = strippedCss();
    const plain = css.replace(forcedColorsBlock(css), "");
    const selected = plain.indexOf(
      '[data-pretable-option][aria-selected="true"]',
    );
    const disabled = rulesSelecting(
      plain,
      (s) =>
        s.includes('[data-pretable-option][aria-disabled="true"]') &&
        !s.includes(":not("),
    );
    expect(disabled.length).toBeGreaterThan(0);
    expect(disabled[0]?.index).toBeGreaterThan(selected);
    expect(disabled.map((m) => m[2]).join("")).toMatch(
      /color:\s*var\(--pretable-text-dim\)/,
    );
    expect(disabled.map((m) => m[2]).join("")).toMatch(/cursor:\s*default/);
    for (const [, selector] of rulesSelecting(
      plain,
      (s) => s.includes("data-pretable-option]") && s.includes(":hover"),
    ))
      expect(selector).toContain(':not([aria-disabled="true"])');
  });

  test("forced-color option focus survives independently of selected and disabled states", () => {
    const css = strippedCss();
    expect(css).not.toContain("[data-active]");
    const forced = forcedColorsBlock(css);
    const active = rulesSelecting(forced, (s) =>
      s.includes("[data-pretable-option][data-pretable-active]"),
    );
    expect(active.map((m) => m[2]).join("")).toMatch(
      /outline:\s*2px solid (?:CanvasText|currentColor)/,
    );
    const disabled = rulesSelecting(forced, (s) =>
      s.includes('[data-pretable-option][aria-disabled="true"]'),
    );
    expect(disabled[0]?.index).toBeGreaterThan(
      forced.indexOf('[data-pretable-option][aria-selected="true"]'),
    );
    const body = disabled.map((m) => m[2]).join("");
    expect(body).toMatch(/color:\s*GrayText/);
    expect(body).toMatch(/background-color:\s*Canvas/);
    expect(body).toMatch(/border-color:\s*GrayText/);
  });

  test("disabled checkbox glyphs have their own contrasting fill and system states win last", () => {
    const css = strippedCss();
    const plain = css.replace(forcedColorsBlock(css), "");
    const disabled = rulesSelecting(plain, (s) =>
      s.includes("[data-pretable-checkbox]:disabled"),
    );
    const body = disabled.map((m) => m[2]).join("");
    expect(body).toMatch(/background:\s*var\(--pretable-bg-grid\)/);
    expect(body).toMatch(/color:\s*var\(--pretable-text-dim\)/);
    expect(body).toMatch(/border-style:\s*dashed/);
    const forced = forcedColorsBlock(css);
    const checked = rulesSelecting(forced, (s) =>
      s.includes('[data-pretable-checkbox][aria-checked="true"]'),
    );
    expect(checked.map((m) => m[2]).join("")).toMatch(
      /border-color:\s*Highlight/,
    );
    expect(checked.map((m) => m[2]).join("")).toMatch(
      /outline-color:\s*CanvasText/,
    );
    const off = rulesSelecting(forced, (s) =>
      s.includes("[data-pretable-checkbox]:disabled"),
    );
    const last = off.at(-1);
    expect(last?.index).toBeGreaterThan(checked[0]?.index ?? Infinity);
    expect(last?.[2]).toMatch(/background-color:\s*Canvas/);
    expect(last?.[2]).toMatch(/color:\s*GrayText/);
    expect(last?.[2]).toMatch(/border-color:\s*GrayText/);
    expect(last?.[2]).toMatch(/outline-color:\s*GrayText/);
  });

  test("the kit text input carries the field box", () => {
    // The three fields each drew their own frame, surface, ink and font —
    // three hand-kept copies of the select trigger's box, which is what made
    // the dialog's field and the picker beside it drift by a pixel and a
    // token at a time. One rule now; the sites keep only their size.
    const css = strippedCss();
    const base = rulesSelecting(
      css,
      (s) =>
        s.includes("data-pretable-text-input]") &&
        !s.includes("::") &&
        !s.includes(":hover") &&
        !s.includes(":focus") &&
        !s.includes(":disabled"),
    );
    expect(base.length, "no kit text-input rule").toBeGreaterThan(0);
    const body = base.map((m) => m[2]).join("");
    for (const decl of [
      /border:\s*1px solid var\(--pretable-control-border, var\(--pretable-rule\)\)/,
      /border-radius:\s*var\(--pretable-radius-control\)/,
      /background:\s*var\(--pretable-bg-grid\)/,
      /color:\s*var\(--pretable-text-cell\)/,
      /font:\s*inherit/,
      /box-sizing:\s*border-box/,
      // The inner inset is the kit's too — the same 6px the select trigger
      // holds its label at, so a stacked field and picker line up inside.
      /padding-inline:\s*6px/,
    ])
      expect(body).toMatch(decl);

    // Ring and disabled ink in the state section, like every other kit.
    const state = rulesSelecting(
      css,
      (s) =>
        s.includes("data-pretable-text-input]:focus-visible") ||
        s.includes("data-pretable-text-input]:disabled"),
    )
      .map((m) => m[2])
      .join("");
    expect(state).toMatch(/outline:\s*2px solid var\(--pretable-focus-ring\)/);
    expect(state).toMatch(/color:\s*var\(--pretable-text-dim\)/);
    expect(state).toMatch(/cursor:\s*default/);
  });

  test("the kit checkbox carries the square, checked and under forced colours", () => {
    const css = strippedCss();
    // The base rule alone: the checked rules declare a background and a
    // colour of their own, and letting them into this bucket would let the
    // fill vouch for the box.
    const base = rulesSelecting(
      css,
      (s) =>
        s.includes("data-pretable-checkbox]") &&
        !s.includes("aria-checked") &&
        !s.includes("::") &&
        !s.includes(":hover") &&
        !s.includes(":focus") &&
        !s.includes(":disabled"),
    );
    expect(base.length, "no kit checkbox rule").toBeGreaterThan(0);
    const body = base.map((m) => m[2]).join("");
    for (const decl of [
      /width:\s*16px/,
      /height:\s*16px/,
      /border:\s*1px solid var\(--pretable-checkbox-border\)/,
      /background:\s*var\(--pretable-checkbox-bg\)/,
      /border-radius:\s*3px/,
      /cursor:\s*pointer/,
      /display:\s*inline-flex/,
      /padding:\s*0/,
      // The glyph is a kit icon with no size of its own here; the font-size
      // and the leading are what keep a check from pushing the 16px box out.
      /font-size:\s*11px/,
      /line-height:\s*1/,
      /color:\s*var\(--pretable-checkbox-checked-fg\)/,
    ])
      expect(body).toMatch(decl);

    // Both checked states fill, and both fill the BORDER too — a checked box
    // that kept the unchecked border reads as a half-drawn control.
    for (const state of ["true", "mixed"]) {
      const rules = rulesSelecting(css, (s) =>
        s.includes(`data-pretable-checkbox][aria-checked="${state}"]`),
      );
      expect(
        rules.length,
        `nothing fills a checkbox at aria-checked="${state}"`,
      ).toBeGreaterThan(0);
      const filled = rules.map((m) => m[2]).join("");
      expect(filled).toMatch(
        /background:\s*var\(--pretable-checkbox-checked-bg\)/,
      );
      expect(filled).toMatch(
        /border-color:\s*var\(--pretable-checkbox-checked-bg\)/,
      );
    }

    const state = rulesSelecting(
      css,
      (s) =>
        s.includes("data-pretable-checkbox]:focus-visible") ||
        s.includes("data-pretable-checkbox]:disabled"),
    )
      .map((m) => m[2])
      .join("");
    expect(state).toMatch(/outline:\s*2px solid var\(--pretable-focus-ring\)/);
    expect(state).toMatch(/cursor:\s*default/);

    // Disabled ink must bring its neutral surface with it, never dim the
    // glyph while leaving it on the checked accent fill.
    const plain = css.replace(forcedColorsBlock(css), "");
    const off = rulesSelecting(plain, (s) =>
      s.includes("data-pretable-checkbox]:disabled"),
    );
    expect(off.length, "nothing disables a kit checkbox").toBeGreaterThan(0);
    for (const [, selector, decls] of off)
      expect(
        decls,
        `"${selector.trim()}" omits the disabled glyph’s contrasting surface`,
      ).toMatch(/background:\s*var\(--pretable-bg-grid\)/);

    // Forced colours erase the fill AND the glyph's colour, which between
    // them are the whole of what a checkbox says — the committed option's
    // failure exactly, answered the same way.
    const forced = forcedColorsBlock(css);
    for (const checked of ["true", "mixed"]) {
      const rules = rulesSelecting(forced, (s) =>
        s.includes(`data-pretable-checkbox][aria-checked="${checked}"]`),
      );
      expect(
        rules.length,
        `aria-checked="${checked}" is unanswered under forced colours`,
      ).toBeGreaterThan(0);
      const bodies = rules.map((m) => m[2]).join("");
      expect(bodies).toMatch(/forced-color-adjust:\s*none/);
      expect(bodies).toMatch(/background-color:\s*Highlight/);
      expect(bodies).toMatch(/color:\s*HighlightText/);
      expect(bodies).not.toMatch(/var\(--pretable-/);
    }
    const grayed = rulesSelecting(
      forced,
      (s) =>
        s.includes(":disabled") &&
        (s.includes("data-pretable-checkbox]") ||
          s.includes("data-pretable-text-input]")),
    );
    for (const attr of ["data-pretable-checkbox]", "data-pretable-text-input]"])
      expect(
        grayed.map((m) => m[1]).join(""),
        `[${attr} is not in the forced-colours disabled list`,
      ).toContain(attr);
    expect(grayed.map((m) => m[2]).join("")).toMatch(/color:\s*GrayText/);
  });

  test("no element-type selector targets a kit control", () => {
    // The kit attribute is the whole contract: `input[data-pretable-…]` and
    // `button[data-pretable-…]` say the control is an <input> or a <button>,
    // which is the component's business and not the stylesheet's — and a
    // descendant `… input` reaches whatever a consumer renders inside the
    // surface, kit control or not. Both shapes are what Task 8 removes when
    // the sites start wearing [data-pretable-text-input] and
    // [data-pretable-checkbox].
    //
    // The site list is the source, not a hand-kept alternation: every site
    // that has a kit component behind it is policed, so a new one is covered
    // the day it joins the list rather than the day someone remembers this
    // regex. `data-pretable-filter-join` is deliberately NOT here — it is no
    // kit control, and its element type is load-bearing: the SAME attribute
    // rides a <span> (the run's leading `Where`) that must not take the
    // button's border, so `button[…]` there is the selector doing its job.
    const kitAttrs = [
      ...PUSH_BUTTON_SITES,
      ...SELECT_SITES,
      ...TEXT_INPUT_SITES,
      ...CHECKBOX_SITES,
    ]
      .flatMap((site) => attrsFor(site))
      // `attrsFor` carries the `]` terminator; the element-type shape needs
      // the bare attribute name so `[` can follow it here.
      .map((attr) => attr.slice(0, -1))
      .concat(["data-pretable-text-input", "data-pretable-checkbox"]);
    const typed = new RegExp(
      `(^|[\\s,(])(input|button|select|textarea)\\[(${kitAttrs.join("|")})`,
    );
    const css = strippedCss();
    const offenders = rulesSelecting(
      css,
      (s) => typed.test(s) || /[\])]\s+input(\[|:|\s|$)/.test(s),
    ).map((m) => m[1].trim());
    expect(
      offenders,
      `element-type selectors on kit controls: ${offenders.join(" | ")}`,
    ).toEqual([]);
  });

  test("a push-button site rule declares only what is its own", () => {
    // The kit rules own the box: the border, the background, the radius, the
    // cursor, the font, the flex centring, the ring and the disabled ink. A
    // site that redeclares any of them is the old per-site copy coming back —
    // twelve of which is how the buttons drifted apart in the first place.
    //
    // `position: relative` is deliberately NOT on this list. It stays per
    // site, on the three buttons that buy WCAG 2.5.8 target size with an
    // ::after: only those need a containing block, and the kit rule that gave
    // it to every icon button is what is being removed.
    const css = strippedCss();
    const OWNED = [
      /(?:^|[;{\s])border:\s*0/,
      /(?:^|[;{\s])background:\s*transparent/,
      /border-radius:\s*var\(--pretable-radius-control\)/,
      /(?:^|[;{\s])cursor:\s*pointer/,
      /(?:^|[;{\s])font:\s*inherit/,
      /(?:^|[;{\s])display:\s*inline-flex/,
      /(?:^|[;{\s])align-items:\s*center/,
      /(?:^|[;{\s])justify-content:\s*center/,
      /(?:^|[;{\s])box-sizing:\s*border-box/,
    ];
    // A labelled button speaks in the accent, an icon button is a fixed box
    // that will not stretch — each on its own kit attribute, so each is
    // forbidden only at the sites it covers.
    const LABELLED_OWNED = [/(?:^|[;{\s])color:\s*var\(--pretable-accent\)/];
    const ICON_OWNED = [
      /(?:^|[;{\s])flex:\s*none/,
      /(?:^|[;{\s])padding:\s*0\s*;/,
    ];
    // The kit select rule owns the field box the four pickers used to each
    // declare: the frame, the surface, the ink, the font and the pointer. A
    // picker site that redeclares any of them is the per-site copy coming
    // back. Its SIZE and its flex participation are its own, and stay.
    const SELECT_OWNED = [
      /(?:^|[;{\s])display:\s*inline-flex/,
      /(?:^|[;{\s])border:\s*1px solid var\(--pretable-control-border, var\(--pretable-rule\)\)/,
      /border-radius:\s*var\(--pretable-radius-control\)/,
      /(?:^|[;{\s])background:\s*var\(--pretable-bg-grid\)/,
      /(?:^|[;{\s])color:\s*var\(--pretable-text-cell\)/,
      /(?:^|[;{\s])font:\s*inherit/,
      /(?:^|[;{\s])cursor:\s*pointer/,
    ];
    // The kit text-input rule owns the field box the three fields used to
    // each declare: the frame, the surface, the ink, the font and the
    // border-box. Same shape as the select's list, because it is the same
    // box — a field and the picker beside it are one family. A site keeps
    // its SIZE, its inset and its flex participation.
    const TEXT_INPUT_OWNED = [
      /(?:^|[;{\s])border:\s*1px solid var\(--pretable-control-border, var\(--pretable-rule\)\)/,
      /border-radius:\s*var\(--pretable-radius-control\)/,
      /(?:^|[;{\s])background:\s*var\(--pretable-bg-grid\)/,
      /(?:^|[;{\s])color:\s*var\(--pretable-text-cell\)/,
      /(?:^|[;{\s])font:\s*inherit/,
      /(?:^|[;{\s])box-sizing:\s*border-box/,
    ];
    // The kit checkbox rule owns the 16px square outright — there is no
    // per-site size here, unlike every other kind: a checkbox is one size
    // everywhere in the grid. So a site that names any of these is the
    // second hand-kept copy the collapse exists to remove.
    // `display: inline-flex` is the kit's; `display: flex` at the boolean
    // cell is not the same declaration, and is that site's own placement
    // decision (centre a 16px control inside a data cell), so the forbidden
    // pattern below names the kit's value and nothing carves anything out.
    const CHECKBOX_OWNED = [
      /(?:^|[;{\s])width:\s*16px/,
      /(?:^|[;{\s])height:\s*16px/,
      /(?:^|[;{\s])border:\s*1px solid var\(--pretable-checkbox-border\)/,
      /(?:^|[;{\s])background:\s*var\(--pretable-checkbox-bg\)/,
      /border-radius:\s*3px/,
      /(?:^|[;{\s])cursor:\s*pointer/,
      /(?:^|[;{\s])display:\s*inline-flex/,
    ];
    // What each site genuinely OWNS, and must keep after the collapse: a
    // size, a reveal, an alignment. Without this the guard passes for a site
    // whose rule was deleted outright rather than collapsed into the kit.
    // `null` means the site owns nothing of its own — for those the check
    // runs the other way: nothing left is fine, something left is not,
    // because whatever it were would be the kit's.
    const OWN: Record<string, RegExp | null> = {
      // Only ever rode the four-site shared ghost rule; the collapse takes
      // every line of it. What lays `+ filter` out is its block container.
      "filter-add": null,
      "add-group": /align-self:\s*flex-start/,
      "expand-all": /flex-direction:\s*row/,
      // Rides the expansion block's :has() rule, which is keyed on its
      // partner's attribute, so it names nothing of its own either.
      "collapse-all": null,
      "filter-clear": /align-self:\s*flex-end/,
      "tool-reset": /align-self:\s*flex-end/,
      "filter-funnel": /width:\s*18px|inline-size:\s*18px/,
      "column-menu-button": /width:\s*18px|inline-size:\s*18px/,
      "tool-row-menu-button": /inline-size:\s*18px|width:\s*18px/,
      "chip-remove": /width:\s*14px|inline-size:\s*14px/,
      "filter-row-remove": /inline-size:\s*24px|width:\s*24px/,
      "tool-group-remove": /inline-size:\s*24px|width:\s*24px/,
      // The dialog's picker is 28px, full width, with the dialog's 7px inset;
      // the builder's and the aggregate picker are 24px flex items.
      "filter-operator": /block-size:\s*28px/,
      "filter-row-column": /block-size:\s*24px/,
      "filter-row-operator": /block-size:\s*24px/,
      aggregate: /block-size:\s*24px/,
      // The dialog's field is 28px like its picker; the builder's is the
      // section's 24px flex item; the search box is a full-width band.
      "filter-value": /block-size:\s*28px/,
      "filter-row-value": /block-size:\s*24px/,
      "tool-search": /inline-size:\s*100%/,
      // The one checkbox site with anything of its own: the boolean cell
      // centres its square in the column. Every other checkbox is the kit's
      // square and nothing else, so `null` here means what it means for the
      // ghost buttons — anything left selecting it belongs to the kit.
      "bool-cell": /margin:\s*0 auto/,
      "row-select": null,
      "row-select-all": null,
      "tool-column-toggle": null,
      "hide-grouped": null,
      "filter-choice": null,
      "filter-row-choice": null,
    };

    for (const site of [
      ...PUSH_BUTTON_SITES,
      ...SELECT_SITES,
      ...TEXT_INPUT_SITES,
      ...CHECKBOX_SITES,
    ]) {
      const attrs = attrsFor(site);
      // Every rule that NAMES the site and is not a state or a pseudo —
      // including the :has() ancestor rules, which is where two of these
      // sites keep the whole of what they own.
      const rules = rulesSelecting(
        css,
        (selector) =>
          attrs.some((attr) => selector.includes(attr)) &&
          !selector.includes("::") &&
          !selector.includes(":hover") &&
          !selector.includes(":focus") &&
          !selector.includes(":disabled"),
      );
      const forbidden = CHECKBOX_SITES.includes(site)
        ? CHECKBOX_OWNED
        : TEXT_INPUT_SITES.includes(site)
          ? TEXT_INPUT_OWNED
          : SELECT_SITES.includes(site)
            ? SELECT_OWNED
            : [
                ...OWNED,
                ...(LABELLED_BUTTON_SITES.includes(site)
                  ? LABELLED_OWNED
                  : ICON_OWNED),
              ];
      for (const [, selector, body] of rules) {
        for (const owned of forbidden) {
          expect(
            body,
            `"${selector.trim()}" redeclares ${owned} — the kit rule owns it`,
          ).not.toMatch(owned);
        }
      }

      // And the positive half: the site still says what is genuinely its own.
      // Without it every assertion above is satisfied by deleting the rule,
      // which is a different bug wearing this guard's green.
      const own = OWN[site];
      if (own) {
        expect(
          rules.map((m) => m[2]).join("\n"),
          `${site} declares nothing of its own — its rule was deleted, not collapsed`,
        ).toMatch(own);
      } else {
        expect(
          rules.length,
          `${site} owns nothing of its own, so anything left selecting it belongs to the kit`,
        ).toBe(0);
      }

      // The ring and the disabled ink are the kit's — but the ban is on the
      // DECLARATION, not on the rule. The funnel and the header ⋮ both answer
      // :focus-visible with `opacity: 1`: that is a keyboard REVEAL of a
      // hover-hidden control, the site's own business, and a guard demanding
      // zero :focus-visible rules per site would have driven it out of the
      // file — a keyboard-focused funnel that stays invisible.
      //
      // Per ATTRIBUTE, not per site: the dialog's value field is three of
      // them, and holding only the first to these would leave the min/max
      // twins free to draw their own ring.
      for (const attr of attrs) {
        for (const [, selector, body] of rulesSelecting(css, (selector) =>
          selector.includes(`${attr}:focus-visible`),
        )) {
          expect(
            body,
            `"${selector.trim()}" draws ${site} its own focus ring; the kit owns the ring`,
          ).not.toMatch(/(?:^|[;{\s])outline(?:-[a-z]+)?:/);
        }
        for (const [, selector, body] of rulesSelecting(css, (selector) =>
          selector.includes(`${attr}:disabled`),
        )) {
          for (const decl of [/(?:^|[;{\s])color:/, /(?:^|[;{\s])cursor:/]) {
            expect(
              body,
              `"${selector.trim()}" gives ${site} its own disabled treatment; the kit owns it`,
            ).not.toMatch(decl);
          }
        }

        // No icon site is disabled today, so this is latent — but the rule is
        // the kit's (#573): a disabled button answers nothing to :hover, and a
        // site rule that skips :not(:disabled) would paint a hover background
        // on a disabled control the day one of these sites gains that state.
        for (const [, selector] of rulesSelecting(css, (selector) =>
          selector.includes(`${attr}:hover`),
        )) {
          // A comma-grouped selector can carry another site's hover alongside
          // this one — checking the whole string lets that OTHER part's
          // `:not(:disabled)` vouch for a part that has none of its own. Split
          // on the comma and hold only THIS site's part to that requirement.
          const parts = selector
            .split(",")
            .filter((part) => part.includes(`${attr}:hover`));
          expect(
            parts.length,
            `"${selector.trim()}" matched ${attr}:hover but no comma-part contains it`,
          ).toBeGreaterThan(0);
          for (const part of parts) {
            expect(
              part,
              `"${part.trim()}" hovers ${site} without :not(:disabled)`,
            ).toMatch(":not(:disabled)");
          }
        }
      }
    }
  });

  test("the kit rules bracket the site rules in source order", () => {
    // Everything above rests on source order, because every one of these
    // rules sits at :where()'s zero specificity: the kit's shared box has to
    // come BEFORE the site rules so a site's size or alignment still wins,
    // and the kit's :focus-visible and :disabled have to come AFTER them so
    // no site rule can overwrite the ring or the disabled ink from below.
    //
    // Both halves pass: the shared box sits ahead of every site rule, and the
    // ring and the disabled ink sit behind all of them. Site rules inside the
    // trailing @media blocks are excluded from "last" — those blocks set only
    // opacity and hit-areas, never colour, so they cannot be the rule this
    // ordering protects against.
    const css = strippedCss();
    const kitBase = css.indexOf(
      ":where([data-pretable-button], [data-pretable-icon-button])",
    );
    expect(kitBase, "no kit base rule").toBeGreaterThan(-1);
    // The select trigger's shared box is a SECOND kit base rule, and the four
    // picker sites rest on the same ordering. Anchoring only on the buttons'
    // would let the select rule move below its sites unnoticed.
    const kitSelectBase = css.search(/:where\(\[data-pretable-select\]\)\s*\{/);
    expect(kitSelectBase, "no kit select base rule").toBeGreaterThan(-1);
    // The field box and the 16px square are two more kit base rules, each
    // with its own sites resting on the same ordering. Anchored with the
    // `{` so a DESCENDANT rule (`:where([data-pretable-checkbox]) …`) cannot
    // stand in for the base rule that moved — the trap SP2 hit with a bare
    // indexOf on a selector prefix.
    const kitTextInputBase = css.search(
      /:where\(\[data-pretable-text-input\]\)\s*\{/,
    );
    expect(kitTextInputBase, "no kit text-input base rule").toBeGreaterThan(-1);
    const kitCheckboxBase = css.search(
      /:where\(\[data-pretable-checkbox\]\)\s*\{/,
    );
    expect(kitCheckboxBase, "no kit checkbox base rule").toBeGreaterThan(-1);

    const positions = (attr: string) => {
      const out: number[] = [];
      for (let at = css.indexOf(attr); at > -1; at = css.indexOf(attr, at + 1))
        out.push(at);
      return out;
    };
    const sitePositions = [
      ...PUSH_BUTTON_SITES,
      ...SELECT_SITES,
      ...TEXT_INPUT_SITES,
      ...CHECKBOX_SITES,
    ].flatMap((site) => attrsFor(site).flatMap((attr) => positions(attr)));
    expect(sitePositions.length, "no site rules at all").toBeGreaterThan(0);
    expect(
      kitBase,
      "the kit's shared box comes after a site rule, which then cannot win at equal specificity",
    ).toBeLessThan(Math.min(...sitePositions));
    expect(
      kitSelectBase,
      "the kit select's shared box comes after a site rule, which then cannot win at equal specificity",
    ).toBeLessThan(
      Math.min(
        ...SELECT_SITES.flatMap((site) => positions(`data-pretable-${site}]`)),
      ),
    );
    // The same claim for the other two kits, each against its OWN sites: a
    // kit rule that slid below one of the sites it draws loses to it at
    // equal specificity, and nothing else in this file would notice.
    for (const [what, base, sites] of [
      ["text input", kitTextInputBase, TEXT_INPUT_SITES],
      ["checkbox", kitCheckboxBase, CHECKBOX_SITES],
    ] as const) {
      const own = sites.flatMap((site) =>
        attrsFor(site).flatMap((attr) => positions(attr)),
      );
      // A kit whose sites all happen to be unstyled has nothing to be ahead
      // of, and `Math.min()` of an empty list is `Infinity` — which would
      // pass this vacuously rather than skip it.
      if (own.length === 0) continue;
      expect(
        base,
        `the kit ${what}'s shared box comes after a site rule, which then cannot win at equal specificity`,
      ).toBeLessThan(Math.min(...own));
    }

    // Measured against the site rules OUTSIDE the media blocks: the coarse
    // and forced-colours blocks at the end of the layer are the file's last
    // word by construction, and holding the state rules after those would say
    // nothing about the ordering this design rests on.
    const firstMedia = css.indexOf("@media");
    expect(firstMedia, "no @media block at all").toBeGreaterThan(-1);
    const lastSite = Math.max(...sitePositions.filter((at) => at < firstMedia));

    const ring = css.search(
      /:where\(\s*\[data-pretable-button\]:focus-visible/,
    );
    expect(ring, "no kit focus-visible rule").toBeGreaterThan(-1);
    expect(
      ring,
      "the kit ring precedes a site rule, which can then overwrite it at equal specificity",
    ).toBeGreaterThan(lastSite);
    const disabled = css.search(/:where\(\s*\[data-pretable-button\]:disabled/);
    expect(disabled, "no kit disabled rule").toBeGreaterThan(-1);
    expect(
      disabled,
      "the kit disabled treatment precedes a site rule, which can then overwrite it",
    ).toBeGreaterThan(lastSite);

    // The select trigger's states, held to the same order for the same reason.
    const selectRing = css.search(/\[data-pretable-select\]:focus-visible/);
    expect(selectRing, "no kit select focus-visible rule").toBeGreaterThan(-1);
    expect(
      selectRing,
      "the kit select ring precedes a site rule, which can then overwrite it",
    ).toBeGreaterThan(lastSite);
    const selectDisabled = css.search(/\[data-pretable-select\]:disabled/);
    expect(selectDisabled, "no kit select disabled rule").toBeGreaterThan(-1);
    expect(
      selectDisabled,
      "the kit select disabled treatment precedes a site rule, which can then overwrite it",
    ).toBeGreaterThan(lastSite);

    // The checkbox's ring offset overrides the shared ring's `-2px`, and both
    // selectors are :where()-flattened to (0,0,0), so ORDER is the whole of
    // what makes it win. Above the shared rule it is silently undone and
    // every checkbox rings inside its own box again — a state that looks
    // like a recoloured border, with nothing else in this suite the wiser.
    const checkboxOffset = css.search(
      /:where\(\[data-pretable-checkbox\]:focus-visible\)\s*\{/,
    );
    expect(checkboxOffset, "no kit checkbox ring-offset rule").toBeGreaterThan(
      -1,
    );
    expect(
      checkboxOffset,
      "the checkbox's ring offset precedes the shared ring, which then overwrites it at equal specificity",
    ).toBeGreaterThan(ring);
  });

  test("a focused cell draws its ring with `outline`, never `box-shadow`", () => {
    // Two reasons, both load-bearing:
    //
    // 1. box-shadow is not additive across rules — the last one wins outright,
    //    so a ring in that slot takes the cell's ONE shadow with it. That cost
    //    the frozen-column seam for as long as a cell held focus, back when the
    //    seam was a per-cell shadow; the seam has since moved off the cell
    //    entirely, but the slot is still winner-takes-all and the next shadow a
    //    cell wants would lose it the same way.
    // 2. Every other focus affordance in this stylesheet — twisty, group chip,
    //    menu item — is a 2px outline. A cell drawing an inset shadow instead
    //    is an inconsistency a consumer cannot restyle in one place.
    const css = fs
      .readFileSync(GRID_CSS, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    const focusRules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) =>
      m[1].includes('data-pretable-focused="true"'),
    );
    expect(focusRules.length, "no focused-cell rules at all").toBeGreaterThan(
      0,
    );
    for (const [, selector, body] of focusRules) {
      expect(
        body,
        `focus rule "${selector.trim()}" draws its ring with box-shadow, which takes the cell's one shadow slot`,
      ).not.toMatch(/box-shadow:/);
    }
  });

  test("one rule rings a focused cell, and it covers ARIA-only cells", () => {
    // There used to be two: an `outline` keyed on [data-pretable-cell] and an
    // inset `box-shadow` keyed on [role="gridcell"]. @pretable/react puts BOTH
    // attributes on the same element, so every focused cell drew two rings.
    // Collapsing them must not drop the ARIA arm — a custom renderer that emits
    // the ARIA grid pattern without pretable's data attributes still gets the
    // fill from the aria-selected rule, and must still get the ring.
    const css = fs
      .readFileSync(GRID_CSS, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    const focusRules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(
      (m) =>
        m[1].includes('data-pretable-focused="true"') &&
        /outline:/.test(m[2]) &&
        !m[1].includes("data-pretable-row"),
    );
    expect(
      focusRules.length,
      `expected exactly one cell focus-ring rule, found ${focusRules.length}`,
    ).toBe(1);
    const selector = focusRules[0][1];
    expect(selector).toContain(
      '[data-pretable-cell][data-pretable-focused="true"]',
    );
    expect(selector).toContain(
      '[role="gridcell"][data-pretable-focused="true"]',
    );
  });

  test("row hover is declared after the pinned surfaces so it reaches them", () => {
    // Everything here is :where()-flattened to (0,0,0), so source order is the
    // only cascade lever. Declared before the pinned rules, hover loses on
    // pinned cells and a hovered row visibly breaks in half at the frozen edge.
    const css = fs.readFileSync(GRID_CSS, "utf8");
    const pinned = css.indexOf(
      '[data-pretable-cell][data-pretable-pinned="left"]',
    );
    const hover = css.indexOf("[data-pretable-row]:hover [data-pretable-cell]");
    expect(pinned, "no pinned rule").toBeGreaterThan(-1);
    expect(hover, "no hover rule").toBeGreaterThan(-1);
    expect(hover, "hover must come after the pinned surfaces").toBeGreaterThan(
      pinned,
    );
  });

  test("header cells reset the button border before drawing the tokenized divider", () => {
    const css = fs.readFileSync(GRID_CSS, "utf8");
    const rule = css.match(
      /:where\(\[data-pretable-header-cell\]\)\s*\{([\s\S]*?)\}/,
    )?.[1];
    expect(rule, "no [data-pretable-header-cell] rule found").toBeDefined();
    expect(rule).toMatch(
      /border:\s*0;[\s\S]*border-right:\s*var\(--pretable-rule-width,\s*1px\)\s*solid\s*var\(--pretable-rule-vertical,\s*var\(--pretable-rule\)\)/,
    );
  });

  test("the row hairline and the column divider read different tokens", () => {
    // The whole point of the split: a theme must be able to drop the vertical
    // cage without also erasing row separation. If both axes resolve to the
    // same token again, that capability is silently gone. The fallback chain
    // on the vertical declarations (`--pretable-rule-vertical, var(--pretable-rule)`)
    // is deliberate — a theme predating the axis split still needs to fall
    // back to `--pretable-rule`, not to no vertical token at all — so this
    // regex checks for the vertical TOKEN NAME appearing at all, which a
    // collapsed-axis edit (deleting `-vertical` and reusing `--pretable-rule`
    // outright) would fail.
    const css = fs.readFileSync(GRID_CSS, "utf8");
    const cellRule = css.match(
      /:where\(\[data-pretable-cell\]\)\s*\{([\s\S]*?)\}/,
    )?.[1];
    expect(cellRule, "no [data-pretable-cell] rule found").toBeDefined();
    expect(cellRule).toMatch(
      /border-right:\s*var\(--pretable-rule-width,\s*1px\)\s*solid\s*var\(--pretable-rule-vertical,\s*var\(--pretable-rule\)\)/,
    );
    expect(cellRule).toMatch(
      /border-bottom:\s*var\(--pretable-rule-width,\s*1px\)\s*solid\s*var\(--pretable-rule\);/,
    );
  });

  test("header cells take their text color from the header token", () => {
    // The surface renders header cells as <button>, which carries a UA color.
    // The skin owns the reset, so this rule is the only thing standing between
    // `--pretable-text-header` and a header that renders in buttontext.
    const css = fs.readFileSync(GRID_CSS, "utf8");
    const rule = css.match(
      /:where\(\[data-pretable-header-cell\]\)\s*\{([\s\S]*?)\}/,
    )?.[1];
    expect(rule, "no [data-pretable-header-cell] rule found").toBeDefined();
    expect(rule).toMatch(/color:\s*var\(--pretable-text-header\)/);
  });

  test("header cells reset the UA button background", () => {
    // Header cells are <button> (pretable-surface.tsx). Without this reset the
    // UA ButtonFace fill paints, and the grid only looks right in apps that
    // happen to ship a reset — both of ours import Tailwind Preflight, which is
    // why this went unnoticed. Every other button in the file resets explicitly.
    const css = fs.readFileSync(GRID_CSS, "utf8");
    const rule = css.match(
      /:where\(\[data-pretable-header-cell\]\)\s*\{([\s\S]*?)\}/,
    )?.[1];
    expect(rule, "no [data-pretable-header-cell] rule found").toBeDefined();
    expect(rule).toMatch(/background:\s*transparent/);
  });

  test("small controls use the control radius, surfaces use the card radius", () => {
    const css = fs.readFileSync(GRID_CSS, "utf8");
    // Read from the kit rule, not the funnel's: the radius moved onto the
    // component the funnel now renders. The funnel is still the subject —
    // it is a [data-pretable-icon-button] — but the declaration is shared.
    const kit = css.match(
      /:where\(\[data-pretable-button\], \[data-pretable-icon-button\]\)\s*\{([\s\S]*?)\}/,
    )?.[1];
    expect(kit, "no kit push-button rule found").toBeDefined();
    expect(kit).toMatch(/border-radius:\s*var\(--pretable-radius-control\)/);
    const viewport = css.match(
      /:where\(\[data-pretable-scroll-viewport\]\)\s*\{([\s\S]*?)\}/,
    )?.[1];
    expect(viewport).toMatch(/border-radius:\s*var\(--pretable-radius-frame\)/);
  });

  test("grid.css styles the kit listbox the enum combobox pops open", () => {
    const css = fs.readFileSync(GRID_CSS, "utf8");
    expect(css).toMatch(/:where\(\[data-pretable-listbox\]\)/);
    expect(css).toMatch(
      /:where\(\[data-pretable-option\]\[aria-selected="true"\]\)/,
    );
  });

  test("grid.css styles the date calendar popover", () => {
    const css = fs.readFileSync(GRID_CSS, "utf8");
    expect(css).toMatch(/:where\(\[data-pretable-date-popover\]\)/);
    expect(css).toMatch(
      /:where\(\[data-pretable-date-day\]\[aria-selected="true"\]\)/,
    );
    expect(css).toMatch(
      /:where\(\[data-pretable-date-day\]\[data-pretable-date-today\]\)/,
    );
  });

  test("grid.css styles every element of the drag-to-group panel", () => {
    const css = fs.readFileSync(GRID_CSS, "utf8");
    // The panel's DOM is a fixed contract (@pretable/react emits exactly
    // these); an unstyled one of them ships as a naked <span> or <button>.
    for (const attr of [
      "data-pretable-group-panel",
      "data-pretable-group-panel-empty",
      "data-pretable-group-chip",
      "data-pretable-chip-handle",
      "data-pretable-chip-label",
      "data-pretable-chip-remove",
      "data-pretable-chip-drop-indicator",
    ]) {
      expect(css, `no rule for [${attr}]`).toMatch(
        new RegExp(`:where\\(\\[${attr}\\]`),
      );
    }
    // Drag feedback and the keyboard's focus ring are the two states the panel
    // is unusable without.
    expect(css).toMatch(
      /:where\(\[data-pretable-group-panel\]\[data-pretable-group-panel-active\]\)/,
    );
    expect(css).toMatch(
      /:where\(\[data-pretable-group-chip\]\[data-pretable-chip-dragging\]\)/,
    );
    const chipFocus = css.match(
      /:where\(\[data-pretable-group-chip\]:focus-visible\)\s*\{[^}]*\}/,
    );
    expect(chipFocus?.[0]).toMatch(/var\(--pretable-focus-ring\)/);
    // The strip's height is a token, not a literal — @pretable/react reads the
    // same one to subtract it from viewportHeight.
    const panel = css.match(
      /:where\(\[data-pretable-group-panel\]\)\s*\{[^}]*\}/,
    );
    expect(panel?.[0]).toMatch(/var\(--pretable-group-panel-height\)/);
  });

  test("the icon rule keeps a literal size fallback", () => {
    const css = fs.readFileSync(GRID_CSS, "utf8");
    const rule = css.match(/:where\(\[data-pretable-icon\]\)\s*\{[^}]*\}/)?.[0];
    expect(rule, "no [data-pretable-icon] rule found").toBeDefined();
    // An SVG with a viewBox and no width has no useful intrinsic size, so a
    // bare var() against a theme that predates the token computes to
    // `width: auto` — measured at 54px for the chip grip, which drags the
    // drag-to-group strip's height up with it. Same reasoning as
    // --pretable-group-indent.
    for (const axis of ["width", "height"]) {
      expect(rule, `${axis} has no literal fallback`).toMatch(
        new RegExp(`${axis}:\\s*var\\(--pretable-icon-size,\\s*\\d+px\\)`),
      );
    }
  });

  test("grid.css styles the column menu and its ⋮ button", () => {
    const css = fs.readFileSync(GRID_CSS, "utf8");
    expect(css).toMatch(/:where\(\[data-pretable-column-menu-button\]\)/);
    expect(css).toMatch(/:where\(\[data-pretable-column-menu\]\)/);
    expect(css).toMatch(/:where\(\[data-pretable-menu-item\]\)/);
    // The ⋮ hides with the funnel, but an OPEN menu must keep its button lit.
    expect(css).toMatch(
      /:where\(\[data-pretable-column-menu-button\]\[aria-expanded="true"\]\)/,
    );
  });

  test("portaled popovers declare the whole inherited trio themselves", () => {
    // Stripped: this guard asserts an ABSENCE too, and the comment explaining
    // why `font: inherit` is wrong would otherwise satisfy the match.
    const css = strippedCss();
    // These render into document.body, so NOTHING declared on the scroll
    // viewport reaches them: family, size and colour all fall back to the
    // consumer's own body. This guard used to check family alone, which is
    // exactly the half the filter dialog had — it drew at the host page's
    // font size while every other popover sat at the cell size.
    for (const block of [
      /:where\(\[data-pretable-filter-menu\]\)\s*\{[^}]*\}/,
      /:where\(\[data-pretable-listbox\]\)\s*\{[^}]*\}/,
      /:where\(\[data-pretable-date-popover\]\)\s*\{[^}]*\}/,
      /:where\(\[data-pretable-column-menu\]\)\s*\{[^}]*\}/,
    ]) {
      const match = css.match(block);
      expect(match?.[0]).toMatch(/font-family:\s*var\(--pretable-font-sans\)/);
      expect(match?.[0]).toMatch(
        /font-size:\s*var\(--pretable-font-size-cell\)/,
      );
      expect(match?.[0]).toMatch(/color:\s*var\(--pretable-text-cell\)/);
      // The shorthand is the trap, not the fix: it resets size and
      // line-height to the HOST page's before the longhands are read.
      expect(match?.[0]).not.toMatch(/font:\s*inherit/);
    }
    // The filter dialog and the column menu both host kit controls that
    // declare `font: inherit` themselves (the Clear button, every menu
    // item) — and a `link` button has no fixed block-size, so without an
    // explicit line-height here those controls fall through to the HOST
    // page's. The kit listbox joins them since it became a KIT surface
    // (#580): PretableSelect and the enum editor both render it, and a kit
    // control dropped into an option would read the host page's leading.
    // The calendar doesn't have this exposure: it sets its own row heights
    // directly, so a fourth trio member would be redundant there.
    for (const block of [
      /:where\(\[data-pretable-filter-menu\]\)\s*\{[^}]*\}/,
      /:where\(\[data-pretable-column-menu\]\)\s*\{[^}]*\}/,
      /:where\(\[data-pretable-listbox\]\)\s*\{[^}]*\}/,
    ]) {
      const match = css.match(block);
      expect(match?.[0]).toMatch(/line-height:\s*[^;]+/);
    }
  });

  test("the reorder ghost takes the HEADER's type, not the cell's", () => {
    const css = strippedCss();
    // Portaled like the popovers above, but what it draws is a copy of the
    // header cell it was dragged from — so the cell trio would be the wrong
    // one even if it inherited.
    const rule = css.match(
      /:where\(\[data-pretable-reorder-ghost\]\)\s*\{[^}]*\}/,
    )?.[0];
    expect(rule, "no [data-pretable-reorder-ghost] rule found").toBeDefined();
    expect(rule).toMatch(/font-family:\s*var\(--pretable-font-sans\)/);
    expect(rule).toMatch(/font-size:\s*var\(--pretable-font-size-header\)/);
    expect(rule).toMatch(/color:\s*var\(--pretable-text-header\)/);
    const header = css.match(
      /:where\(\[data-pretable-header-cell\]\)\s*\{[^}]*\}/,
    )?.[0];
    const weight = header?.match(/font-weight:\s*(\d+)/)?.[1];
    expect(weight, "no font-weight on the header cell").toBeDefined();
    expect(rule).toMatch(new RegExp(`font-weight:\\s*${weight}`));
  });

  test("a hover highlight never paints on a disabled control", () => {
    const css = strippedCss();
    // Every button below is disabled somewhere in @pretable/react — the pin
    // menu's current placement, the calendar's month steppers at min/max, the
    // pane's actions with nothing to act on. A bare :hover paints the enabled
    // highlight on all of them, which reads as "click me" on the one control
    // that cannot be clicked.
    const disablable = [
      "data-pretable-menu-item",
      "data-pretable-date-header",
      "data-pretable-filter-add",
      "data-pretable-add-group",
      "data-pretable-expand-all",
      "data-pretable-collapse-all",
    ];
    const unguarded = rulesSelecting(
      css,
      (selector) =>
        selector.includes(":hover") &&
        !selector.includes(":not(:disabled)") &&
        disablable.some((attr) => selector.includes(attr)),
    ).map((m) => m[1].trim());
    expect(unguarded).toEqual([]);
  });

  test("a disabled control dims by token and drops the pointer", () => {
    const css = strippedCss();
    for (const attr of [
      "data-pretable-menu-item",
      "data-pretable-date-header",
    ]) {
      const rules = rulesSelecting(
        css,
        (selector) => selector.includes(attr) && selector.includes(":disabled"),
      );
      expect(rules.length, `no :disabled rule for [${attr}]`).toBeGreaterThan(
        0,
      );
      const body = rules.map((m) => m[2]).join("");
      expect(body).toMatch(/color:\s*var\(--pretable-text-dim\)/);
      expect(body).toMatch(/cursor:\s*default/);
    }
  });

  test("the filter dialog's fields wear the product's focus ring", () => {
    const css = strippedCss();
    // Without a ring of its own a field keeps the UA's, which takes the
    // CONSUMER's accent-color — a different colour and shape from the ring on
    // the identical controls in the tool pane. Since the collapse that ring
    // is the KIT's, on `[data-pretable-text-input]`, rather than a rule of
    // the dialog's own scoped to `[data-pretable-filter-menu] input`: the
    // dialog's fields ARE kit text inputs, and the same declaration written
    // twice is what drifts. So the claim is checked where it now lives, and
    // it must still reach all three of the dialog's fields.
    const rules = rulesSelecting(
      css,
      (selector) =>
        selector.includes("data-pretable-text-input]:focus-visible") ||
        (selector.includes("data-pretable-filter-menu") &&
          selector.includes(":focus-visible")),
    );
    expect(rules.length).toBeGreaterThan(0);
    const body = rules.map((m) => m[2]).join("");
    expect(body).toMatch(/outline:\s*2px solid var\(--pretable-focus-ring\)/);
    // The selector must be the KIT attribute, not a dialog-scoped copy: a
    // rule saying `[data-pretable-filter-menu] input:focus-visible` would
    // satisfy the assertion above while leaving the builder's identical
    // field and the pane's search box on the UA ring.
    expect(
      rules.map((m) => m[1]).join(""),
      "the dialog's field ring is a local copy again; the kit owns it",
    ).toContain("data-pretable-text-input]:focus-visible");
    // And the three fields still exist as sites, so the ring has something
    // to reach; that they RENDER a kit text input is pinned in
    // @pretable/react's attribute-contract suite, which can see the DOM.
    for (const attr of [
      "data-pretable-filter-value]",
      "data-pretable-filter-min]",
      "data-pretable-filter-max]",
    ]) {
      expect(css, `no rule for [${attr}`).toContain(attr);
    }
  });

  test("body cells clip their own content instead of spilling into the next column", () => {
    const css = fs.readFileSync(GRID_CSS, "utf8");
    const cellRule = css.match(
      /:where\(\[data-pretable-cell\]\)\s*\{([\s\S]*?)\}/,
    )?.[1];
    expect(cellRule, "no [data-pretable-cell] rule found").toBeDefined();
    // Cells are absolutely positioned, so an unclipped long value renders on
    // top of its neighbour rather than being cut off at the column edge.
    expect(cellRule).toMatch(/overflow:\s*hidden/);
  });

  test("alignment uses justify-content, and the trailing edge is safe", () => {
    // Cells are flex containers (`display: flex`) and an unwrapped cell value is
    // an anonymous flex item, which `text-align` cannot move — only
    // `justify-content` can. And plain `flex-end` clips an over-wide value at
    // its LEADING edge under `overflow: hidden`, rendering 1,234,567 as a
    // legible, plausible, WRONG 34,567. `safe` falls back to start-alignment
    // rather than overflowing the start edge.
    const css = fs.readFileSync(GRID_CSS, "utf8");
    const rule = css.match(
      /:where\(\s*\[data-pretable-cell\]\[data-pretable-column-align="end"\][\s\S]*?\{([\s\S]*?)\}/,
    )?.[1];
    expect(rule, "no align=end rule found").toBeDefined();
    expect(rule).toMatch(/justify-content:\s*safe flex-end/);
    expect(rule).not.toMatch(/text-align/);
  });

  test("rows with a wrapped cell top-align so first lines share a baseline", () => {
    // Cells are `align-items: center`, which in a variable-height row makes every
    // cell centre independently and destroys the row's shared first baseline.
    const css = fs.readFileSync(GRID_CSS, "utf8");
    const rule = css.match(
      /:where\(\s*\[data-pretable-row\]:has\(\[data-pretable-wrap="true"\]\)\s+\[data-pretable-cell\]\s*\)\s*\{([\s\S]*?)\}/,
    )?.[1];
    expect(rule, "no wrapped-row alignment rule found").toBeDefined();
    expect(rule).toMatch(/align-items:\s*flex-start/);
  });

  test("wrapped-row alignment follows the row-selection rule in source order", () => {
    // Every selector in this file is :where()-flattened to (0,0,0), so source
    // order is the ONLY thing that lets the wrapped-row rule reach the checkbox
    // cell — the row-selection rule sets `align-items: center` on it. Move the
    // alignment rule above that one and the checkbox silently goes back to
    // floating in the middle of a three-line row while every other cell sits at
    // the top. Nothing else in the suite would notice.
    const css = fs.readFileSync(GRID_CSS, "utf8");
    const rowSelect = css.indexOf('[data-pretable-row-select-cell="true"]');
    const wrapAlign = css.indexOf(
      '[data-pretable-row]:has([data-pretable-wrap="true"]) [data-pretable-cell]',
    );
    expect(rowSelect, "row-selection rule not found").toBeGreaterThan(-1);
    expect(wrapAlign, "wrapped-row alignment rule not found").toBeGreaterThan(
      -1,
    );
    expect(
      wrapAlign,
      "wrapped-row alignment must come AFTER the row-selection rule",
    ).toBeGreaterThan(rowSelect);
  });

  test("numeric and date cells get tabular figures without changing family", () => {
    const css = fs.readFileSync(GRID_CSS, "utf8");
    expect(css).toMatch(/font-variant-numeric:\s*tabular-nums lining-nums/);
    // The old rule swapped in the mono stack, which put a typographic seam down
    // every numeric column. One family throughout; the numerals do the aligning.
    expect(css).not.toMatch(/data-pretable-numeric/);
  });

  test("the selected-cell rule sets color only, not background", () => {
    // @pretable/react sets `aria-selected` and `data-pretable-selected` from
    // the same condition, and :where([role="gridcell"][aria-selected="true"])
    // follows this rule at equal (0,0,0) specificity — so a `background` here
    // has never painted. The `color` line HAS: nothing else sets a color on a
    // selected cell.
    const css = fs.readFileSync(GRID_CSS, "utf8");
    const rule = css.match(
      /:where\(\[data-pretable-cell\]\[data-pretable-selected="true"\]\)\s*\{([\s\S]*?)\}/,
    )?.[1];
    expect(rule, "no selected-cell rule found").toBeDefined();
    expect(rule).toMatch(/color:\s*var\(--pretable-text-selected\)/);
    expect(rule).not.toMatch(/background/);
  });

  test("grid.css styles no element the surface cannot emit", () => {
    // [data-pretable-toolbar] and [data-pretable-status-bar] were styled from
    // day one and are emitted by nothing in @pretable/react — verified by grep
    // across every .ts/.tsx/.mdx in the repo. Dead skin invites consumers to
    // target a contract that does not exist.
    const css = fs.readFileSync(GRID_CSS, "utf8");
    expect(css).not.toMatch(/data-pretable-toolbar/);
    expect(css).not.toMatch(/data-pretable-status-bar/);
  });

  test("hover and selection tint the surface instead of replacing it", () => {
    // Both state fills are translucent in all three shipped themes — Excel
    // sets --pretable-bg-hover to `transparent` outright, and
    // --pretable-selection-bg is an 8% color-mix in Excel and Material and a
    // literal rgba at 10% light / 16% dark in pretable. Declared as the
    // `background` SHORTHAND these rules replace the surface fill the earlier
    // rules painted. Translucency is the load-bearing property, not the
    // color-mix: whichever form a theme writes it in, the shorthand loses the
    // opaque fill underneath. On a pinned cell
    // that is a real bug, not a cosmetic one: pinned cells are
    // `position: sticky; z-index: 1` with unpinned cells scrolling underneath,
    // so a hovered or selected pinned cell that loses its opaque fill lets the
    // scrolled-under column print straight through it. As a background-IMAGE
    // layer the state composes OVER the surface color instead.
    // Comments are stripped first so prose mentioning `background` can't satisfy
    // (or trip) these assertions.
    const css = fs
      .readFileSync(GRID_CSS, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "");

    const hover = css.match(
      /:where\(\[data-pretable-row\]:hover \[data-pretable-cell\]\)\s*\{([\s\S]*?)\}/,
    )?.[1];
    expect(hover, "no hover rule").toBeDefined();
    expect(hover).toMatch(
      /background-image:\s*linear-gradient\(\s*var\(--pretable-bg-hover\),\s*var\(--pretable-bg-hover\),?\s*\)/,
    );
    expect(
      hover,
      "hover must not use the background shorthand: it resets background-color and makes sticky cells transparent",
    ).not.toMatch(/background:\s/);

    const selection = css.match(
      /:where\(\[role="gridcell"\]\[aria-selected="true"\]\)\s*\{([\s\S]*?)\}/,
    )?.[1];
    expect(selection, "no selection fill rule").toBeDefined();
    expect(selection).toMatch(
      /background-image:\s*linear-gradient\(\s*var\(--pretable-selection-bg\),\s*var\(--pretable-selection-bg\),?\s*\)/,
    );
    expect(
      selection,
      "selection must not use the background shorthand: same sticky-transparency failure as hover",
    ).not.toMatch(/background:\s/);
  });

  test("overlays read the elevation token, not the drag ghost's", () => {
    // Four of the five things that took --pretable-reorder-ghost-shadow are
    // popovers; only one was ever a drag ghost. The name is now what is lifted.
    const css = fs.readFileSync(GRID_CSS, "utf8");
    expect(css).not.toMatch(/reorder-ghost-shadow/);
    expect(css).toMatch(/box-shadow:\s*var\(--pretable-shadow-overlay\)/);
  });

  test("dark mode overrides the overlay shadow", () => {
    // A black shadow on a #1c1c1c surface is invisible; without an override
    // every dark-mode popover reads as flat.
    const css = fs.readFileSync(path.join(THEMES_DIR, "material.css"), "utf8");
    const dark = css.match(/\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/)?.[1];
    expect(dark, "no dark block").toBeDefined();
    expect(dark).toMatch(/--pretable-shadow-overlay:/);
  });

  test("the delta presentation carries direction by more than colour", () => {
    // Comments stripped first: this file's prose names ▲ and ▼ (explaining why
    // they are NOT used), which would otherwise satisfy the very check below.
    const css = fs
      .readFileSync(GRID_CSS, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "");

    // Colour, from the ramp.
    expect(
      css.match(/:where\(\[data-pretable-delta="up"\]\)\s*\{([\s\S]*?)\}/)?.[1],
      "no delta=up rule",
    ).toMatch(/color:\s*var\(--pretable-positive\)/);
    expect(
      css.match(
        /:where\(\[data-pretable-delta="down"\]\)\s*\{([\s\S]*?)\}/,
      )?.[1],
      "no delta=down rule",
    ).toMatch(/color:\s*var\(--pretable-negative\)/);
    expect(
      css.match(
        /:where\(\[data-pretable-delta="flat"\]\)\s*\{([\s\S]*?)\}/,
      )?.[1],
      "no delta=flat rule",
    ).toMatch(/color:\s*var\(--pretable-text-dim\)/);

    // ...AND a marker, so direction survives greyscale, colour-blindness and a
    // printed page. Red/green is the worst possible pair for the commonest
    // deficiency, so colour alone would be no signal at all for those readers.
    // The marker is an element from the icon set emitted by PretableDelta —
    // cells.test.tsx asserts one appears per direction; grid.css's half of the
    // contract is sizing a slot for it.
    expect(css, "grid.css reserves no marker slot inside a delta").toMatch(
      /:where\(\[data-pretable-delta\] \[data-pretable-icon\]\)\s*\{/,
    );

    // And the marker must NOT be a font-rendered glyph. SP2b removed ▲ and ▼
    // from this grid because a text glyph re-renders in whatever font the
    // active theme picked — weight, size and baseline all move between Excel's
    // Aptos Narrow, Material's Roboto and pretable's own stack, and on most UI
    // stacks the characters are absent entirely and fall through to a platform
    // symbol font. No rule scoped to a delta may declare `content:`.
    const deltaRules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) =>
      m[1].includes("data-pretable-delta"),
    );
    expect(deltaRules.length, "no delta rules at all").toBeGreaterThan(0);
    for (const [, selector, body] of deltaRules) {
      expect(
        body,
        `delta rule "${selector.trim()}" declares generated text content; the direction marker is an element, not a font glyph`,
      ).not.toMatch(/content:/);
    }
  });

  test("the status presentation carries state by dot AND label", () => {
    const css = fs
      .readFileSync(GRID_CSS, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "");

    const base = css.match(
      /:where\(\[data-pretable-status\]\)\s*\{([\s\S]*?)\}/,
    )?.[1];
    expect(base, "no status rule").toBeDefined();
    // The label is the signal that survives greyscale, so it must render in the
    // ordinary cell ink — tint it and the state is back to being colour alone.
    expect(base).toMatch(/color:\s*var\(--pretable-text-cell\)/);

    const dot = css.match(
      /:where\(\[data-pretable-status\]\)::before\s*\{([\s\S]*?)\}/,
    )?.[1];
    expect(dot, "no status dot rule").toBeDefined();
    // Empty content: the dot is a shape, not invented text. That is also why it
    // is allowed to be generated content when the delta's marker is not — a
    // border-radius box has no font to re-render in.
    expect(dot).toMatch(/content:\s*""/);
    expect(dot).toMatch(/border-radius:\s*50%/);
    expect(dot).toMatch(/background:\s*var\(--pretable-text-dim\)/);

    for (const tone of ["positive", "negative", "warning", "info"]) {
      const rule = css.match(
        new RegExp(
          `:where\\(\\[data-pretable-status="${tone}"\\]\\)::before\\s*\\{([\\s\\S]*?)\\}`,
        ),
      )?.[1];
      expect(rule, `no status=${tone} rule`).toBeDefined();
      expect(rule).toMatch(
        new RegExp(`background:\\s*var\\(--pretable-${tone}\\)`),
      );
    }
  });

  test("the badge is a hairline chip and never tints its own fill", () => {
    // A tinted chip cannot pass AA. Tinting the fill with the text's own hue
    // costs ~0.6 of contrast against this ramp: 4.38/4.13/4.32/4.49 at a 10%
    // tint over white, and worse the deeper it goes — every one of them under
    // 4.5. The website's hand-rolled pills shipped at 14% (3.89–4.24), which is
    // the failure this rule exists to replace. So the fill stays the grid
    // surface, the boundary is a hairline (--pretable-rule-strong is 4.00:1 on
    // pretable's white grid and only owes 3:1 as a UI boundary), and TONE RIDES
    // THE TEXT, where what it measures depends on the ground the chip inherits:
    // 4.83–5.17 on a white grid surface (pretable, Excel), 4.71–5.04 on
    // Material's #fcfcfc. The assertions below read none of these numbers —
    // they pin the structure, and the numbers are why the structure is this.
    const css = fs
      .readFileSync(GRID_CSS, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "");

    const base = css.match(
      /:where\(\[data-pretable-badge\]\)\s*\{([\s\S]*?)\}/,
    )?.[1];
    expect(base, "no badge rule").toBeDefined();
    expect(base).toMatch(/border:\s*1px solid var\(--pretable-rule-strong\)/);
    expect(base).toMatch(/background:\s*var\(--pretable-bg-grid\)/);
    expect(base).toMatch(/color:\s*var\(--pretable-text-cell\)/);

    for (const tone of ["positive", "negative", "warning", "info"]) {
      const rule = css.match(
        new RegExp(
          `:where\\(\\[data-pretable-badge\\]\\[data-pretable-tone="${tone}"\\]\\)\\s*\\{([\\s\\S]*?)\\}`,
        ),
      )?.[1];
      expect(rule, `no badge tone=${tone} rule`).toBeDefined();
      expect(rule).toMatch(new RegExp(`color:\\s*var\\(--pretable-${tone}\\)`));
    }

    // The load-bearing half: NO rule scoped to a badge may fill from the ramp,
    // by any spelling. A `color-mix` of the tone into the surface is exactly
    // the shape of the failure, and it is what a later hand looking to make the
    // chips "read louder" would reach for first.
    const badgeRules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) =>
      m[1].includes("data-pretable-badge"),
    );
    expect(badgeRules.length, "no badge rules at all").toBeGreaterThan(0);
    for (const [, selector, body] of badgeRules) {
      expect(
        body,
        `badge rule "${selector.trim()}" tints its fill from the semantic ramp; every tint drops the chip below 4.5:1`,
      ).not.toMatch(
        /background[^;]*var\(--pretable-(positive|negative|warning|info)\)/,
      );
      expect(
        body,
        `badge rule "${selector.trim()}" mixes a fill; the badge's fill is the grid surface, untinted`,
      ).not.toMatch(/background[^;]*color-mix/);
    }

    // The dot a TONED badge carries, which nothing asserted until now — and the
    // docs page describes it, so deleting this rule silently made that page
    // wrong. It exists because dropping the tinted fill above fixed the
    // contrast but left tone readable only by reading the label; the dot puts
    // it back as shape, so scanning a column is spotting again.
    const dot = css.match(
      /:where\(\[data-pretable-badge\]\[data-pretable-tone\]\)::before\s*\{([\s\S]*?)\}/,
    )?.[1];
    expect(
      dot,
      "no toned-badge ::before rule. The dot is the only tone channel that " +
        "survives peripheral vision, and `grid/cell-presentations.mdx` tells " +
        "readers it is there.",
    ).toBeDefined();
    expect(dot).toMatch(/content:\s*""/);
    // `currentColor`, not a per-tone background: that is what makes the dot
    // track the label's tone with no rule per tone, and it is the claim the
    // docs page makes about greyscale (same hue as the label, so the label is
    // still what separates one tone from another).
    expect(dot).toMatch(/background:\s*currentColor/);

    // Not also asserting the pseudo-element stays outside :where() — the
    // "no pseudo-element inside :where()" test below already covers every rule
    // in the file, and it fires on this one. A second copy here would be a
    // check with nothing of its own to catch.
  });

  test("the entity's secondary line is dimmed by a token, never by opacity", () => {
    // Every hand-rolled version of this pattern reached for opacity and every
    // one of them failed AA: the website's Day P&L percentage rendered 2.27:1
    // and its `.symbolSub` company name 3.88:1, both from an `opacity` on
    // otherwise-compliant ink. Opacity cannot reach 4.5:1 and still read as
    // secondary, so the subordination is carried by a token that was computed
    // (--pretable-text-dim, 7.72:1 on the grid) plus type size.
    const css = fs
      .readFileSync(GRID_CSS, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "");

    const container = css.match(
      /:where\(\[data-pretable-entity\]\)\s*\{([\s\S]*?)\}/,
    )?.[1];
    expect(container, "no entity rule").toBeDefined();
    expect(container).toMatch(/flex-direction:\s*column/);

    const primary = css.match(
      /:where\(\[data-pretable-entity-primary\]\)\s*\{([\s\S]*?)\}/,
    )?.[1];
    expect(primary, "no entity primary rule").toBeDefined();
    // Both lines are in a fixed-width, `overflow: hidden` cell, so an
    // un-ellipsised long name is simply chopped mid-glyph at the column edge.
    expect(primary).toMatch(/text-overflow:\s*ellipsis/);

    const secondary = css.match(
      /:where\(\[data-pretable-entity-secondary\]\)\s*\{([\s\S]*?)\}/,
    )?.[1];
    expect(secondary, "no entity secondary rule").toBeDefined();
    expect(secondary).toMatch(/color:\s*var\(--pretable-text-dim\)/);
    expect(secondary).toMatch(/text-overflow:\s*ellipsis/);

    const entityRules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) =>
      m[1].includes("data-pretable-entity"),
    );
    expect(entityRules.length, "no entity rules at all").toBeGreaterThan(0);
    for (const [, selector, body] of entityRules) {
      expect(
        body,
        `entity rule "${selector.trim()}" dims with opacity; the secondary line takes --pretable-text-dim, which was computed against the surface`,
      ).not.toMatch(/opacity:/);
    }
  });

  describe("tool panel (SP1)", () => {
    const stripped = strippedCss;
    const toolRules = (css: string) =>
      rulesSelecting(css, (sel) => sel.includes("data-pretable-tool-"));

    test("the layout wrapper takes the card chrome and the viewport inside surrenders its own", () => {
      // With the panel on by default, the surface's outer box is the
      // `[data-pretable-tool-layout]` row. The card border/radius/shadow have
      // to move UP onto it — otherwise the rail docks visibly OUTSIDE the
      // card's frame — and the viewport must stop drawing its own copy or
      // every edge inside the card doubles.
      const css = stripped();
      const layout = css.match(
        /:where\(\[data-pretable-tool-layout\]\)\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(layout, "no [data-pretable-tool-layout] rule").toBeDefined();
      expect(layout).toMatch(/border:\s*var\(--pretable-frame\)/);
      expect(layout).toMatch(/border-radius:\s*var\(--pretable-radius-frame\)/);
      expect(layout).toMatch(/box-shadow:\s*var\(--pretable-shadow-card\)/);
      // The wrapper clips its square-cornered children to its own radius;
      // without it every child's corner pokes through the rounded frame.
      expect(layout).toMatch(/overflow:\s*hidden/);

      const viewportInside = css.match(
        /:where\(\[data-pretable-tool-layout\]\)\s*:where\(\[data-pretable-scroll-viewport\]\)\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(
        viewportInside,
        "no rule stripping the viewport's chrome inside the layout wrapper",
      ).toBeDefined();
      expect(viewportInside).toMatch(/border:\s*0/);
      // Square corners on the inner viewport — the wrapper's radius does the
      // rounding; a kept radius draws a hairline sliver at every card corner.
      expect(viewportInside).toMatch(/border-radius:\s*0/);
      expect(viewportInside).toMatch(/box-shadow:\s*none/);
    });

    test("the group panel and error strip surrender their frame inside the wrapper and redraw the seam as a bottom border", () => {
      // Outside the wrapper those boxes draw their own border and rely on the
      // viewport's top border for the seam beneath them. Inside it the
      // viewport's border is gone, so without this rule the seam vanishes —
      // and their own side/top borders would double against the wrapper's
      // frame. One rule does both: zero the frame, redraw the seam as
      // border-bottom.
      const css = stripped();
      const surrender = css.match(
        /:where\(\[data-pretable-tool-layout\]\)\s*:where\(\[data-pretable-group-panel\]\),\s*:where\(\[data-pretable-tool-layout\]\)\s*:where\(\[data-pretable-body-state="error-strip"\]\)\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(
        surrender,
        "no rule surrendering the group panel's / error strip's frame inside the layout wrapper",
      ).toBeDefined();
      expect(surrender).toMatch(/border:\s*0/);
      expect(surrender).toMatch(/border-radius:\s*0/);
      expect(surrender).toMatch(
        /border-bottom:\s*1px solid var\(--pretable-rule-header\)/,
      );
    });

    test("the rail borrows the header's surface and the pane the toolbar's", () => {
      // The panel is CHROME, not content: the rail sits on the same plane as
      // the header strip and the pane on the toolbar's. If either falls back
      // to the grid surface it reads as a data region with buttons in it.
      const css = stripped();
      const rail = css.match(
        /:where\(\[data-pretable-tool-rail\]\)\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(rail, "no [data-pretable-tool-rail] rule").toBeDefined();
      expect(rail).toMatch(/background:\s*var\(--pretable-bg-header\)/);

      const pane = css.match(
        /:where\(\[data-pretable-tool-pane\]\)\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(pane, "no [data-pretable-tool-pane] rule").toBeDefined();
      expect(pane).toMatch(/background:\s*var\(--pretable-bg-toolbar\)/);
    });

    test("tool-panel rules read only tokens the theme contract declares", () => {
      // The panel must not smuggle a new --pretable-* name past the theme
      // contract: a var() that no theme declares resolves to nothing, and the
      // contract test only proves that names RESOLVE — an element-scoped
      // invention (`--pretable-tool-width: 264px` declared and read in the
      // same section) would resolve and still be a token no theme owns.
      // The contract here is what pretable.css declares, the same source the
      // token contract test loads.
      const contract = tokenContract();
      expect(contract.size, "pretable.css declares no tokens?").toBeGreaterThan(
        20,
      );

      const rules = toolRules(stripped());
      expect(rules.length, "no tool-panel rules at all").toBeGreaterThan(0);
      for (const [, selector, body] of rules) {
        for (const [, name] of body.matchAll(/var\(\s*(--[a-zA-Z0-9-]+)/g)) {
          expect(
            contract.has(name),
            `tool-panel rule "${selector.trim()}" reads ${name}, which is outside the token contract`,
          ).toBe(true);
        }
        expect(
          body,
          `tool-panel rule "${selector.trim()}" declares a custom property; the panel adds no tokens`,
        ).not.toMatch(/--[a-zA-Z0-9-]+\s*:/);
      }
    });

    test("a hidden column dims by token, and nothing in the panel dims by opacity", () => {
      // The entity-secondary precedent, verbatim: every opacity-dimmed
      // secondary this repo has shipped failed WCAG AA, because opacity
      // multiplies away a contrast that --pretable-text-dim holds by
      // construction. The ban covers the whole section, not just the hidden
      // row — a faded row is also a dimmed label, and dimmed-by-fade is the
      // presentation a hidden column owns.
      const css = stripped();
      const hidden = css.match(
        /:where\(\s*\[data-pretable-tool-column-row\]\[data-pretable-column-hidden="true"\]\s*\)\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(hidden, "no hidden-column row rule").toBeDefined();
      expect(hidden).toMatch(/color:\s*var\(--pretable-text-dim\)/);

      for (const [, selector, body] of toolRules(css)) {
        expect(
          body,
          `tool-panel rule "${selector.trim()}" uses opacity; dim by --pretable-text-dim instead`,
        ).not.toMatch(/opacity:/);
      }
    });

    test("the selected tab swaps its surface without the background shorthand", () => {
      // The selected rule FOLLOWS the hover rule at equal (0,0,0)
      // specificity, and the `background` shorthand resets background-image
      // to `none` — so hovering the open tab would show no tint, on exactly
      // the tab a pointer rests on most. Same hazard the selection-fill
      // rules document at the top of grid.css.
      const css = stripped();
      const rule = css.match(
        /:where\(\[data-pretable-tool-tab\]\[aria-selected="true"\]\)\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(rule, "no selected-tab rule").toBeDefined();
      expect(rule).toMatch(/background-color:\s*var\(--pretable-bg-toolbar\)/);
      expect(
        rule,
        "the background shorthand resets background-image and erases the hover tint",
      ).not.toMatch(/background:\s/);
    });

    test("grid.css styles every element of the shell and columns section", () => {
      // Same shape as the drag-to-group panel's guard: the DOM is a fixed
      // contract the React task will emit, and an unstyled member ships as a
      // naked <span> or <button>.
      const css = stripped();
      for (const attr of [
        "data-pretable-tool-rail",
        "data-pretable-tool-tab",
        "data-pretable-tool-pane",
        "data-pretable-tool-section",
        "data-pretable-tool-search",
        "data-pretable-tool-reset",
        "data-pretable-tool-group-label",
        "data-pretable-tool-column-row",
        "data-pretable-tool-row-grip",
        "data-pretable-tool-column-label",
        "data-pretable-tool-row-menu-button",
        "data-pretable-tool-drop-indicator",
      ]) {
        expect(css, `no rule for [${attr}]`).toMatch(
          new RegExp(`:where\\(\\s*\\[${attr}\\]`),
        );
      }
      // The visibility checkbox is the grid's own checkbox control — a kit
      // `PretableCheckbox`, so the box comes from `[data-pretable-checkbox]`
      // and the panel and the selection column cannot drift apart. What is
      // asserted here is that the panel still IDENTIFIES it: an attribute a
      // consumer can select on, and the site guard's own anchor.
      expect(
        css,
        "no rule for [data-pretable-checkbox], which is what draws the visibility toggle",
      ).toMatch(/:where\(\[data-pretable-checkbox\]\)/);
      // The states the panel is unusable without: an open tab, a keyboard
      // ring on tabs and rows, and drag feedback.
      expect(css, "no selected-tab rule").toMatch(
        /:where\(\[data-pretable-tool-tab\]\[aria-selected="true"\]\)/,
      );
      expect(css, "no tab focus-ring rule").toMatch(
        /:where\(\[data-pretable-tool-tab\]:focus-visible\)/,
      );
      // List-tolerant since the grouping section enrolled its rows in the
      // same rule — anchored to the head of a :where() so a stray mention
      // elsewhere cannot satisfy it. The pinned selector must stay the HEAD
      // of the list; append new members after it.
      expect(css, "no row focus-ring rule").toMatch(
        /:where\(\s*\[data-pretable-tool-column-row\]:focus-visible[,\s)]/,
      );
      // List-tolerant tail for the same reason as the focus ring above.
      expect(css, "no dragging-row rule").toMatch(
        /:where\(\s*\[data-pretable-tool-column-row\]\[data-pretable-tool-row-dragging\][,\s)]/,
      );
    });

    test("the frame, the header underline and the scrolled seam each read their own token", () => {
      // The house theme is frameless; the compatibility skins are not. The only
      // way one stylesheet serves both is for every edge to be a token the
      // theme can set to nothing. Four tokens, one per edge or corner, no literal 1px.
      const css = stripped();
      const viewport = css.match(
        /:where\(\[data-pretable-scroll-viewport\]\)\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(viewport, "no scroll-viewport rule").toBeDefined();
      expect(viewport).toMatch(/border:\s*var\(--pretable-frame\)/);
      // The container's corners are the frame's token, not the shared
      // --pretable-radius: a frameless theme squares the container and the
      // menus, popovers and chips keep their radius.
      expect(viewport).toMatch(
        /border-radius:\s*var\(--pretable-radius-frame\)/,
      );

      const panel = css.match(
        /:where\(\[data-pretable-group-panel\]\)\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(panel, "no group-panel rule").toBeDefined();
      expect(panel).toMatch(/border:\s*var\(--pretable-frame\)/);
      expect(panel).toMatch(/border-bottom:\s*0/);
      expect(panel).toMatch(
        /border-radius:\s*var\(--pretable-radius-frame\)\s+var\(--pretable-radius-frame\)\s+0\s+0/,
      );

      const layout = css.match(
        /:where\(\[data-pretable-tool-layout\]\)\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(layout, "no tool-layout rule").toBeDefined();
      expect(layout).toMatch(/border-radius:\s*var\(--pretable-radius-frame\)/);

      // Lookbehind skips the `error, error-strip` colour rule, whose second
      // selector would otherwise match first.
      const strip = css.match(
        /(?<!,\s*):where\(\[data-pretable-body-state="error-strip"\]\)\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(strip, "no error-strip rule").toBeDefined();
      expect(strip).toMatch(
        /border-radius:\s*var\(--pretable-radius-frame\)\s+var\(--pretable-radius-frame\)\s+0\s+0/,
      );

      const header = css.match(
        /:where\(\[data-pretable-header-row\]\)\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(header, "no header-row rule").toBeDefined();
      expect(header).toMatch(
        /border-bottom:\s*1px solid var\(--pretable-rule-header\)/,
      );
      expect(header).not.toMatch(/rule-strong/);

      const scrolled = css.match(
        /:where\(\s*\[data-pretable-scroll-viewport\]\[data-pretable-scrolled\]\s+\[data-pretable-header-row\]\s*\)\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(scrolled, "no scrolled header rule").toBeDefined();
      expect(scrolled).toMatch(/box-shadow:\s*var\(--pretable-shadow-header\)/);

      // No literal frame survives anywhere the token now governs. The
      // selector handed to the predicate stops BEFORE the `{`, so three of
      // the sites (tool-layout, group-panel, error-strip) anchor on
      // end-of-selector: each name also appears as the prefix of longer
      // combinator selectors, and the anchor keeps the sweep on the base rule.
      const literalFrames = rulesSelecting(css, (s) =>
        /scroll-viewport\]\)|tool-layout\]\)\s*$|group-panel\]\)\s*$|header-row\]\)|error-strip"\]\)\s*$/.test(
          s,
        ),
      ).filter((m) =>
        /border(-bottom)?:\s*1px solid var\(--pretable-rule-strong\)/.test(
          m[2],
        ),
      );
      expect(literalFrames.map((m) => m[1].trim())).toEqual([]);
    });
  });

  describe("filter builder (SP2b)", () => {
    // The attributes the DOM-contract guard enumerates. This list is for
    // COVERAGE only — what must exist. What the opacity and token guards
    // POLICE is the whole `data-pretable-filter-` prefix minus the legacy
    // names below, so a builder attribute added by a later task is guarded
    // the day it appears rather than the day someone remembers to list it.
    const BUILDER_ATTRS = [
      "data-pretable-filter-rail",
      "data-pretable-filter-row",
      "data-pretable-filter-join",
      "data-pretable-filter-add",
      "data-pretable-filter-empty",
      "data-pretable-filter-column-hidden",
      "data-pretable-filter-column-grouped",
      "data-pretable-filter-row-column",
      "data-pretable-filter-row-operator",
      "data-pretable-filter-row-value",
      "data-pretable-filter-row-remove",
    ];
    // The header funnel family predates the builder and shares its prefix:
    // `[data-pretable-filter-funnel]`'s hover-reveal is a deliberate
    // `opacity: 0/1` (it reveals a control, it does not dim one), and its
    // menu, chip, clear and active-state rules are the popover's, not the
    // panel's. Exempt by NAME, so the exemption is a closed list and
    // everything else under the prefix is policed by default.
    const LEGACY_FILTER_ATTRS =
      /data-pretable-filter-(?:funnel(?:-slot)?|menu|set|clear|active)(?![a-z0-9-])/g;
    const builderRules = (css: string) =>
      rulesSelecting(css, (sel) =>
        sel.replace(LEGACY_FILTER_ATTRS, "").includes("data-pretable-filter-"),
      );

    test("the rail draws the nesting cue as a border-inline-start rule", () => {
      // THE decision this guard protects: nesting is an indented run behind
      // a vertical hairline, not a bordered card. The difference the guard
      // defends is VISUAL, not arithmetic — a `border` shorthand here costs
      // only a pixel or two more, but it paints a BOX around every group,
      // which is precisely the treatment the indent-and-hairline decision
      // replaced. (The ~14px a level the CSS cites is a real card: border
      // plus padding on both sides.)
      const css = strippedCss();
      const rail = css.match(
        /:where\(\[data-pretable-filter-rail\]\)\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(rail, "no [data-pretable-filter-rail] rule").toBeDefined();
      expect(
        rail,
        "the rail's indent must be drawn by border-inline-start in --pretable-rule; it IS the nesting cue",
      ).toMatch(/border-inline-start:[^;]*var\(--pretable-rule\)/);
      // An indent with no inline padding puts the rows on top of the rule.
      expect(rail).toMatch(/padding-inline-start:/);
      // Having a hairline is not the same as not being a card: a full
      // `border` shorthand ALONGSIDE the inline-start rule satisfies every
      // assertion above while drawing the boxed group this section rejected.
      // Only a `border-*` longhand belongs here.
      expect(
        rail,
        "the rail must not also draw a full border; that is the card this section rejected",
      ).not.toMatch(/border:\s/);
    });

    test("a filtered hidden column dims by token, and nothing in the builder dims by opacity", () => {
      // The entity-secondary precedent again: --pretable-text-dim holds a
      // contrast computed against the surface, and an opacity multiplies it
      // away below AA. Every hand-rolled secondary in this repo has shipped
      // that failure at least once.
      const css = strippedCss();
      const hidden = css.match(
        /:where\(\s*\[data-pretable-filter-row\]\[data-pretable-filter-column-hidden="true"\]\s*\)\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(hidden, "no hidden-column filter row rule").toBeDefined();
      expect(hidden).toMatch(/color:\s*var\(--pretable-text-dim\)/);

      // The grouped-away marking (SP3b) dims by the same token, in a rule of
      // its own.
      const grouped = css.match(
        /:where\(\s*\[data-pretable-filter-row\]\[data-pretable-filter-column-grouped="true"\]\s*\)\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(grouped, "no grouped-away filter row rule").toBeDefined();
      expect(grouped).toMatch(/color:\s*var\(--pretable-text-dim\)/);

      const rules = builderRules(css);
      expect(rules.length, "no filter-builder rules at all").toBeGreaterThan(0);
      for (const [, selector, body] of rules) {
        expect(
          body,
          `filter-builder rule "${selector.trim()}" uses opacity; dim by --pretable-text-dim instead — or, if this is a funnel-family hover-reveal rather than a builder control, add its attribute to LEGACY_FILTER_ATTRS`,
        ).not.toMatch(/opacity:/);
      }
    });

    test("filter-builder rules read only tokens the theme contract declares", () => {
      // Same trap the tool panel's guard closes: a var() no theme declares
      // resolves to nothing, and an element-scoped invention (declared and
      // read inside this section) would resolve and still be a token no theme
      // owns. The builder adds no tokens.
      const contract = tokenContract();
      expect(contract.size, "pretable.css declares no tokens?").toBeGreaterThan(
        20,
      );
      const rules = builderRules(strippedCss());
      expect(rules.length, "no filter-builder rules at all").toBeGreaterThan(0);
      for (const [, selector, body] of rules) {
        for (const [, name] of body.matchAll(/var\(\s*(--[a-zA-Z0-9-]+)/g)) {
          expect(
            contract.has(name),
            `filter-builder rule "${selector.trim()}" reads ${name}, which is outside the token contract`,
          ).toBe(true);
        }
        expect(
          body,
          `filter-builder rule "${selector.trim()}" declares a custom property; the builder adds no tokens`,
        ).not.toMatch(/--[a-zA-Z0-9-]+\s*:/);
      }
    });

    test("grid.css styles every element of the filter builder's DOM contract", () => {
      // These attributes are the contract Tasks 3-5 emit. An unstyled member
      // ships as a naked <button> in the pane — the drag-to-group panel's
      // guard exists for the same reason.
      const css = strippedCss();
      // Every member but two: `data-pretable-filter-column-hidden` and
      // `data-pretable-filter-column-grouped` are STATES on a row, never
      // elements of their own, so they are checked by the dim-row guard
      // above and would only ever be found here as part of the compound
      // selectors that test already pins. They stay in the list because the
      // opacity and token guards read them as builder attributes.
      for (const attr of BUILDER_ATTRS.filter(
        (a) =>
          a !== "data-pretable-filter-column-hidden" &&
          a !== "data-pretable-filter-column-grouped" &&
          // `+ filter` is a kit <PretableButton variant="ghost">, and the
          // ghost look is the component's: the site rule that used to carry
          // it was deleted rather than collapsed, which the push-button site
          // guard's OWN table pins (`filter-add: null`). Its box is proved
          // there and in the kit-button guard, not here.
          a !== "data-pretable-filter-add",
      )) {
        // Anywhere inside the `:where(...)` list, not only at its head: the
        // leaf row's three fields share ONE box and therefore one grouped
        // selector, so a head-anchored match would demand a rule per
        // attribute — i.e. demand the duplication the shared rule avoids.
        // Still anchored to a :where(), so a rule outside the file's flat
        // (0,0,0) cascade cannot satisfy it.
        expect(css, `no rule for [${attr}]`).toMatch(
          new RegExp(`:where\\([^{)]*\\[${attr}\\]`),
        );
      }
      // The join is a <button> in a narrow pane, so it carries a real hit
      // target in its own rule rather than borrowing one from the
      // coarse-pointer block: WCAG 2.5.8 applies to the mouse here too, and
      // the label is the whole target.
      expect(css, "no join-control button rule").toMatch(
        /:where\(button\[data-pretable-filter-join\]\)/,
      );
      // The size sits on the shared rule the button also matches — every
      // selector here is (0,0,0)-flat, so the button gets it verbatim.
      const join = css.match(
        /:where\(\[data-pretable-filter-join\]\)\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(join, "no join-control base rule").toBeDefined();
      expect(join).toMatch(/block-size:\s*24px/);
      expect(join).toMatch(/min-inline-size:\s*(2[4-9]|[3-9]\d|\d{3,})px/);
      // Focus is an OUTLINE, never a box-shadow: the shadow slot is spent on
      // elevation, and a control that grows one loses its ring.
      expect(css, "no join focus ring").toMatch(
        /:where\(\[data-pretable-filter-join\]:focus-visible\)\s*\{[^}]*outline:/,
      );
      // The depth-64 refusal is a DISABLED add button, and disabled dims by
      // token like everything else here. `+ filter` is a kit
      // <PretableButton variant="ghost">, so the disabled treatment and the
      // 24px box are the COMPONENT's — read from the kit rules, which every
      // add action in this section and the grouping one alike matches.
      expect(css, "no disabled state for the kit buttons").toMatch(
        /:where\(\s*\[data-pretable-button\]:disabled[,\s)]/,
      );
      // The add actions carry the same explicit WCAG 2.5.8 claim the join
      // does, so they get the same guard: 24px, on every pointer.
      const add = css.match(
        /:where\(\[data-pretable-button\]\[data-pretable-variant="ghost"\]\)\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(add, "no ghost-variant rule").toBeDefined();
      expect(add).toMatch(/block-size:\s*24px/);

      // The leaf row's remove button, on BOTH axes. It is the one control here
      // with a real alternative already in the file — `[data-pretable-chip-
      // remove]`, which is 14x14 — so the guard states the size rather than
      // trusting that nobody reaches for the drop-in. 24px is WCAG 2.5.8's
      // minimum and the height every other control in this section took.
      const remove = css.match(
        /:where\(\s*\[data-pretable-filter-row-remove\][^{]*\)\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(remove, "no leaf-row remove-button rule").toBeDefined();
      expect(
        remove,
        "the remove button must be at least 24px tall (WCAG 2.5.8); the 14px chip remove is not a drop-in here",
      ).toMatch(/block-size:\s*(2[4-9]|[3-9]\d|\d{3,})px/);
      expect(
        remove,
        "the remove button must be at least 24px wide (WCAG 2.5.8); it holds a glyph, so nothing else gives it width",
      ).toMatch(/inline-size:\s*(2[4-9]|[3-9]\d|\d{3,})px/);
      // A border that lands outside a content-box host makes the 24 a 26 and
      // breaks the alignment the join's rule argues for one section down.
      // The kit rule owns the box-sizing now, for every push-button.
      expect(css).toMatch(
        /:where\(\[data-pretable-button\], \[data-pretable-icon-button\]\)\s*\{[^}]*box-sizing:\s*border-box/,
      );
    });

    test("the leaf row's fields can shrink inside the pane", () => {
      // A control's automatic minimum size is its content — for a picker, its
      // longest option. With the default `min-inline-size: auto` one long
      // header name holds the row wider than the 264px pane — the row still
      // wraps, but every wrap leaves one control alone on its line, which is
      // the layout the wrapping decision exists to avoid. `flex: 1 1 auto`
      // alone does not fix it; the automatic minimum is what overrides the
      // shrink.
      //
      // TWO rules now, not one: the two pickers are kit selects and take
      // their box from the kit rule, so their site rule carries only the
      // size and the flex participation; the value field is an <input>, which
      // no kit rule draws, so it keeps the whole box. Both are held to the
      // same shrink contract here — dropping either attribute out of its rule
      // leaves a control that cannot shrink in a 264px pane.
      // The BOX rules, not merely rules that name the field: the focus ring
      // below names the same attribute, and an earlier draft of this guard
      // let the operator picker fall out of the box rule entirely while the
      // ring alone kept every assertion green.
      const css = strippedCss();
      const pickerRules = rulesSelecting(
        css,
        (sel) =>
          sel.includes("data-pretable-filter-row-column") &&
          !sel.includes(":focus"),
      );
      expect(pickerRules, "no leaf-row picker box rule").toHaveLength(1);
      const [, pickerSelector, pickers] = pickerRules[0]!;
      // Both pickers share it, and so does the grouping section's aggregate
      // picker — one rule is what keeps the two panes from drifting.
      for (const attr of [
        "data-pretable-filter-row-operator",
        "data-pretable-aggregate",
      ]) {
        expect(
          pickerSelector,
          `[${attr}] is not in the leaf row's shared picker rule`,
        ).toContain(attr);
      }
      // The field's own attribute, and only its own: the checklist WRAPPER
      // wore this same attribute until the collapse — `div[…]` told them
      // apart — and now wears `data-pretable-filter-row-set` instead, so a
      // bare-attribute predicate reaches exactly one rule again.
      const fieldRules = rulesSelecting(
        css,
        (sel) =>
          sel.includes("data-pretable-filter-row-value]") &&
          !sel.includes(":focus"),
      );
      expect(fieldRules, "no leaf-row value field box rule").toHaveLength(1);
      const field = fieldRules[0]![2];

      // An EXPLICIT minimum is what overrides the automatic longest-content
      // minimum, and any value does that — so this one is also held to the
      // section's 24px floor. `min-inline-size: 0` shrinks identically while
      // permitting a 4px-wide target, which would make the 2.5.8 claim the
      // block-size makes true on one axis and false on the other.
      for (const [what, body] of [
        ["pickers", pickers],
        ["value field", field],
      ] as const) {
        expect(
          body,
          `the ${what} need an explicit min-inline-size of at least 24px: 0 shrinks the same way but gives back the WCAG 2.5.8 floor on the inline axis`,
        ).toMatch(/min-inline-size:\s*(2[4-9]|[3-9]\d|\d{3,})px/);
        expect(body, `the ${what} do not flex`).toMatch(/flex:\s*1 1 auto/);
        expect(body, `the ${what} are not 24px tall`).toMatch(
          /block-size:\s*24px/,
        );
      }
      // Both take their box-sizing from a KIT rule now — the field from the
      // text input's, the pickers from the select's. Same claim as before,
      // one source instead of two: the 24px the row promises is an OUTER
      // 24px, and a content-box field with a 1px border stands 26 beside a
      // 24px picker.
      expect(
        rulesSelecting(
          css,
          (sel) =>
            sel.includes("data-pretable-text-input]") &&
            !sel.includes("::") &&
            !sel.includes(":hover") &&
            !sel.includes(":focus") &&
            !sel.includes(":disabled"),
        )
          .map((m) => m[2])
          .join(""),
      ).toMatch(/box-sizing:\s*border-box/);
      expect(
        rulesSelecting(
          css,
          (sel) =>
            sel.includes("data-pretable-select]") &&
            !sel.includes("data-pretable-icon]") &&
            !sel.includes("::") &&
            !sel.includes(":hover") &&
            !sel.includes(":focus") &&
            !sel.includes(":disabled"),
        )
          .map((m) => m[2])
          .join(""),
      ).toMatch(/box-sizing:\s*border-box/);
    });

    test("the set shape's checklist takes its own line, and rings by token", () => {
      // Two rules this section argues for in prose and nothing checked. The
      // checklist is a COLUMN of checkboxes in a wrapping row: without
      // `flex-basis: 100%` it sits beside the three 24px fields and sets the
      // row's height to the number of choices — an enum with twelve values
      // would draw a twelve-line row inside a 264px pane.
      // The wrapper wears its OWN attribute since the collapse
      // (`data-pretable-filter-row-set`): while the field was a bare <input>
      // the element type told the two apart, and now that both are kit
      // controls one shared attribute would hand the wrapper the field's
      // 24px size rule.
      const css = strippedCss();
      const list = css.match(
        /:where\(\[data-pretable-filter-row-set\]\)\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(list, "no set-shape checklist rule").toBeDefined();
      expect(
        list,
        "the checklist must take its own line; beside the fields it sets the row's height to the number of choices",
      ).toMatch(/flex-basis:\s*100%/);

      // And its checkboxes ring in the product's token, not the UA's own —
      // from the KIT now, not from a rule of this section's. The claim is
      // the same one this section used to make on its own: the offset is
      // POSITIVE, so the ring surrounds a box that paints to its own edge
      // instead of covering it.
      expect(
        kitCheckboxRingOffset(css),
        "the kit must ring a checkbox outside its box",
      ).toMatch(/outline-offset:\s*1px/);
      // And this section no longer draws one of its own: two copies of one
      // declaration is what the collapse removed.
      const local = rulesSelecting(css, (sel) =>
        /data-pretable-filter-row-choice[^{]*:focus-visible/.test(sel),
      );
      expect(
        local.map((m) => m[1].trim()),
        "the checklist draws its own ring again; the kit owns it",
      ).toEqual([]);
    });

    test("the leaf row wraps", () => {
      // The section's most distinctive break from the columns section's
      // fixed-height row, argued at length in the CSS and — until this guard
      // — deletable with every other guard still green. Five controls do not
      // fit across a 264px pane minus the rails; a nowrap row pushes its
      // trailing control (the remove button) past the pane's edge, which
      // scrolls on the block axis only, so nothing can reach it again.
      const row = strippedCss().match(
        /:where\(\[data-pretable-filter-row\]\)\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(row, "no [data-pretable-filter-row] rule").toBeDefined();
      expect(
        row,
        "the leaf row must wrap; five controls do not fit across the pane and a nowrap row scrolls its remove button out of reach",
      ).toMatch(/flex-wrap:\s*wrap/);
    });
  });

  test("pseudo-element rules keep ::before outside the :where()", () => {
    // `:where([x]::before)` is INVALID: :where() takes a complex-selector-list
    // and a pseudo-element is not one, so a browser drops the entire rule and
    // the status dot silently never paints. Nothing else would catch it —
    // jsdom's parser is lenient, the token-resolution contract still passes
    // (the var is still textually referenced), and the :where()-wrapping test
    // above is satisfied either way. Write `:where([x])::before`.
    const css = fs
      .readFileSync(GRID_CSS, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    // Paren DEPTH, not a regex: `:where([x])::before` and `:where([x]::before)`
    // differ only in where the `::` falls relative to the closing paren, which
    // no flat pattern can tell apart once selectors nest (`:not()`, `:has()`).
    const offenders = [...css.matchAll(/([^{}]+)\{/g)]
      .map((m) => m[1].trim())
      .filter((sel) => sel && !sel.startsWith("@"))
      .filter((sel) => {
        let depth = 0;
        for (let i = 0; i < sel.length; i += 1) {
          if (sel[i] === "(") depth += 1;
          else if (sel[i] === ")") depth -= 1;
          else if (sel[i] === ":" && sel[i + 1] === ":" && depth > 0)
            return true;
        }
        return false;
      });
    expect(
      offenders,
      `pseudo-element inside :where() — a browser drops these rules entirely: ${offenders.join(", ")}`,
    ).toEqual([]);
  });

  describe("filter funnel touch target (WCAG 2.5.8)", () => {
    /**
     * The funnel used to be an 18x18 button and nothing else, which is the tap
     * target a phone got on every filterable column header. WCAG 2.5.8 (Target
     * Size, Minimum) asks for 24x24 CSS px.
     *
     * These are source assertions, not measurements, because jsdom refuses to
     * compute pseudo-element styles at all ("Not implemented: Window's
     * getComputedStyle() method: with pseudo-elements") and lays nothing out
     * regardless. The measurement that actually proved the fix was a hit-test
     * sweep — `document.elementFromPoint` over every pixel around the funnel —
     * run on an iPhone 13 profile in both Chromium and WebKit. What is pinned
     * here is the geometry that measurement depends on, so a later edit that
     * quietly breaks one of these invariants fails in CI rather than on a
     * phone.
     */
    const funnelRule = (css: string) =>
      css.match(
        /:where\(\[data-pretable-filter-funnel\]\)\s*\{([\s\S]*?)\}/,
      )?.[1];
    const afterRule = (css: string) =>
      css.match(
        /:where\(\[data-pretable-filter-funnel\]\)::after\s*\{([\s\S]*?)\}/,
      )?.[1];

    test("the hit area is a 24x24 pseudo-element, and the glyph stays 18x18", () => {
      const css = fs.readFileSync(GRID_CSS, "utf8");
      const base = funnelRule(css);
      expect(base, "no [data-pretable-filter-funnel] rule found").toBeDefined();
      // The drawn control must NOT grow: the header is dense by design, and the
      // hover chip and focus ring are painted on this box.
      expect(base).toMatch(/width:\s*18px/);
      expect(base).toMatch(/height:\s*18px/);

      const after = afterRule(css);
      expect(after, "no funnel ::after hit-area rule found").toBeDefined();
      expect(after).toMatch(/content:\s*""/);
      expect(after).toMatch(/width:\s*var\(--pretable-header-target-width\)/);
      expect(css).toMatch(/--pretable-header-target-width:\s*24px/);
      expect(after).toMatch(/height:\s*24px/);
    });

    test("the hit area is out of flow, so it cannot resize the header box", () => {
      // @pretable/ui's readDensity and @pretable/react's virtualisation both
      // measure header and row height in JS. Anything that grows the header's
      // painted box desynchronises painted layout from measured layout, so the
      // extra 6px has to come from an absolutely positioned box — not from
      // padding on the button, and not from a taller button.
      const css = fs.readFileSync(GRID_CSS, "utf8");
      expect(afterRule(css)).toMatch(/position:\s*absolute/);
      // ...which needs the button as its containing block.
      expect(funnelRule(css)).toMatch(/position:\s*relative/);
      // No padding on the button itself — that WOULD grow its border box.
      // It is the kit icon rule that zeroes it now, for every icon button.
      expect(css).toMatch(
        /:where\(\[data-pretable-icon-button\]\)\s*\{[^}]*padding:\s*0/,
      );
    });

    test("the hit area grows leftward only, clear of the 4px resize strip", () => {
      // @pretable/react parks the funnel slot at `left: -22` and the resize
      // strip at `left: -4` off the column's trailing edge, so the funnel's
      // right edge is flush against the strip.
      //
      // The strip itself is never at risk: it declares `z-index: 2` inside the
      // overlay anchor's stacking context, so it hit-tests above the funnel
      // whatever the funnel does. Measured on an iPhone 13, a centred hit area
      // takes exactly zero of the strip's pixels. What it takes is the
      // FUNNEL's: 3 of its 24px land under the strip, unreachable, and the
      // usable target comes back 21px wide — short of the 24 this rule exists
      // to reach. `right: 0` spends all 6 extra px on the header cell instead,
      // which is a sort target hundreds of px wide.
      const after = afterRule(fs.readFileSync(GRID_CSS, "utf8"));
      expect(after).toMatch(/right:\s*0/);
      // A `left` here would either re-centre the box or stretch it back over
      // the strip; `right: 0` plus a width has to be the whole horizontal
      // constraint.
      expect(after, "funnel hit area must not be left-anchored").not.toMatch(
        /(^|[;{\s])left:/,
      );
    });

    test("the hover-reveal rules still address the funnel, not the hit area", () => {
      // The funnel is invisible until the header row is hovered, the button
      // takes focus, or a filter is active. The hit area rides on the button's
      // own opacity, so those three rules must keep targeting the button.
      const css = fs.readFileSync(GRID_CSS, "utf8");
      expect(css).toMatch(
        /:where\(\[data-pretable-header-row\]:hover \[data-pretable-filter-funnel\]\)/,
      );
      expect(css).toMatch(
        /:where\(\[data-pretable-filter-funnel\]:focus-visible\)/,
      );
      expect(css).toMatch(
        /:where\(\[data-pretable-filter-funnel\]\[data-pretable-filter-active="true"\]\)/,
      );
      expect(funnelRule(css)).toMatch(/opacity:\s*0/);
    });
  });

  describe("header slot geometry (touch re-spacing)", () => {
    /**
     * The offsets that place the resize strip, the funnel and the column menu
     * off a column's trailing edge used to be INLINE STYLES in
     * `pretable-surface.tsx` (`left: -4`, `left: -22`, `left: -40`). Inline
     * style beats
     * every stylesheet rule — `!important` and `@layer` included — so no media
     * query could re-space them, and re-spacing them is the only way three
     * controls fit in a slot narrow enough to sit beside a 96px column.
     *
     * These are source assertions rather than measurements for the same reason
     * as the funnel target block above: jsdom lays nothing out. The measurement
     * that proves the geometry is the hit-test sweep in
     * `apps/website/e2e/grid-header-touch.spec.ts`. What is pinned here is the
     * mechanism that sweep depends on — a token the inline style can read, and
     * a coarse-pointer block that redefines it.
     */
    const overlayBlocks = (css: string) => [
      ...css.matchAll(
        /:where\(\[data-pretable-header-overlays\]\)\s*\{([\s\S]*?)\}/g,
      ),
    ];

    test("the slot offsets are tokens, not hardcoded positions", () => {
      const css = fs.readFileSync(GRID_CSS, "utf8");
      expect(css).toMatch(/--pretable-header-funnel-slot:/);
      expect(css).toMatch(/--pretable-header-menu-slot:/);
      // The strip's offset kept an inline `left: -4` through the touch pass,
      // because it is `display: none` on coarse pointers and nothing needed to
      // move it — which left it as the one piece of header geometry no theme
      // could reach.
      expect(css).toMatch(/--pretable-header-resize-slot:/);
    });

    test("the strip's width is derived from its slot, not declared twice", () => {
      // A themed offset with a literal width would detach the strip from the
      // trailing edge it exists to hug. One number, one place: `left` comes
      // from the token and the width is that token negated.
      const css = fs
        .readFileSync(GRID_CSS, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "");
      const rule = css.match(
        /:where\(\[data-pretable-resize-handle\]\)\s*\{([^}]*)\}/,
      )?.[1];
      expect(rule, "no resize handle rule").toBeDefined();
      expect(rule).toMatch(
        /width:\s*calc\(-1 \* var\(--pretable-header-resize-slot\)\)/,
      );
      expect(rule, "a literal width would out-declare the token").not.toMatch(
        /width:\s*\d/,
      );
    });

    test("a coarse-pointer block re-spaces them", () => {
      // The whole point of moving them: a media query must be able to move the
      // slots. Assert the tokens are redefined INSIDE the coarse block, not
      // merely that such a block exists somewhere in the file.
      const css = fs
        .readFileSync(GRID_CSS, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "");
      const coarse = css.match(
        /@media \(pointer: coarse\)\s*\{([\s\S]*?)\n {2}\}/,
      )?.[1];
      expect(coarse, "no @media (pointer: coarse) block").toBeDefined();
      for (const part of ["width", "gap", "grow"])
        expect(coarse).toMatch(new RegExp(`--pretable-header-target-${part}:`));
    });

    test("the fine-pointer defaults leave room for the funnel's tap target", () => {
      // The strip 4px back from the trailing edge, the funnel 22px back
      // (immediately left of the strip), and the menu 46px back — 24 behind the
      // funnel's slot, not 18, because the funnel's 18px glyph carries a 24px
      // `::after` that reaches to -28.
      //
      // -40 is the value this must never drift back to: there the menu button
      // painted over the last six pixels of the funnel's tap target and the
      // funnel measured 17px reachable, narrower than its own glyph. The
      // measurement lives in `apps/website/e2e/grid-header-touch.spec.ts`;
      // jsdom lays nothing out, so what is pinned here is the number.
      const css = fs
        .readFileSync(GRID_CSS, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "");
      const base = overlayBlocks(css)[0]?.[1];
      expect(base, "no [data-pretable-header-overlays] rule").toBeDefined();
      expect(base).toMatch(/--pretable-header-resize-slot:\s*-4px/);
      expect(base).toMatch(
        /--pretable-header-funnel-slot:\s*calc\(\s*-18px - var\(--pretable-header-target-gap\)/,
      );
      // Behind the funnel's whole TARGET, not its glyph.
      expect(base).toMatch(
        /--pretable-header-menu-slot:\s*calc\(\s*var\(--pretable-header-funnel-slot\) - var\(--pretable-header-target-width\)/,
      );
      expect(css).toMatch(
        /--pretable-header-target-width:\s*24px;\s*--pretable-header-target-gap:\s*4px;\s*--pretable-header-target-grow:\s*0px/,
      );
    });

    test("the coarse block comes after the defaults it overrides", () => {
      // Every selector in this file is :where()-flattened to (0,0,0), so source
      // order is the only cascade lever there is. Declared first, the media
      // query loses and a phone silently keeps the desktop spacing.
      const css = fs.readFileSync(GRID_CSS, "utf8");
      const base = css.indexOf("--pretable-header-target-gap: 4px");
      const coarse = css.indexOf("@media (pointer: coarse)");
      expect(base, "no fine-pointer default").toBeGreaterThan(-1);
      expect(coarse, "no coarse block").toBeGreaterThan(-1);
      expect(
        coarse,
        "the coarse block must follow the defaults",
      ).toBeGreaterThan(base);
    });

    test("the resize strip is dropped on coarse pointers, in CSS", () => {
      // `display: none` rather than a `matchMedia` guard in React: the element
      // then generates no boxes at all — not painted, not hit-testable — and
      // there is no client/server disagreement to hydrate through. A 4px strip
      // is unusable with a finger at any size, so this removes a WCAG 2.5.8
      // failure by removing the control.
      const css = fs
        .readFileSync(GRID_CSS, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "");
      const coarse = css.match(
        /@media \(pointer: coarse\)\s*\{([\s\S]*?)\n {2}\}/,
      )?.[1];
      expect(coarse, "no @media (pointer: coarse) block").toBeDefined();
      expect(coarse).toMatch(
        /:where\(\[data-pretable-resize-handle\]\)\s*\{[^}]*display:\s*none/,
      );
    });

    test("the funnel stops being hover-revealed on coarse pointers", () => {
      // There is no hover on a phone, so a hover-revealed control is simply
      // invisible: the funnel computes `opacity: 0` on every phone today, which
      // makes the 24px target it already has a target nobody can see.
      const css = fs
        .readFileSync(GRID_CSS, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "");
      const coarse = css.match(
        /@media \(pointer: coarse\)\s*\{([\s\S]*?)\n {2}\}/,
      )?.[1];
      expect(coarse).toMatch(
        /:where\(\[data-pretable-filter-funnel\]\)\s*\{[^}]*opacity:\s*1/,
      );
    });

    test("the column menu buys its 24px the same way the funnel did", () => {
      // A transparent, out-of-flow ::after — NOT padding and not a bigger
      // button. The glyph stays 18px because the button is the box the hover
      // chip and the focus ring paint on, and out-of-flow is what guarantees
      // the header's own box cannot change size: @pretable/ui's `readDensity`
      // and @pretable/react's virtualisation both measure header and row height
      // in JS, and a taller header would desynchronise painted from measured.
      const css = fs.readFileSync(GRID_CSS, "utf8");
      const button = css.match(
        /:where\(\[data-pretable-column-menu-button\]\)\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(button, "no column-menu button rule").toBeDefined();
      expect(button).toMatch(/width:\s*18px/);
      expect(button).toMatch(/height:\s*18px/);
      // Zeroed by the kit icon rule now, for every icon button.
      expect(css).toMatch(
        /:where\(\[data-pretable-icon-button\]\)\s*\{[^}]*padding:\s*0/,
      );
      // The ::after needs the button as its containing block.
      expect(button).toMatch(/position:\s*relative/);

      // Inside the coarse block, unlike the funnel's. Unconditional, it would
      // silently widen the menu's DESKTOP hit target from 18px to 24px and take
      // 6px off the header cell's sort area — a fine-pointer geometry change
      // this project is not entitled to make. Matched against the coarse block
      // rather than the whole file, so hoisting it out fails here.
      const coarseOnly = fs
        .readFileSync(GRID_CSS, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .match(/@media \(pointer: coarse\)\s*\{([\s\S]*?)\n {2}\}/)?.[1];
      const after = coarseOnly?.match(
        /:where\(\[data-pretable-column-menu-button\]\)::after\s*\{([\s\S]*?)\}/,
      )?.[1];
      expect(
        after,
        "no column-menu ::after hit-area rule inside @media (pointer: coarse)",
      ).toBeDefined();
      expect(after).toMatch(/content:\s*""/);
      expect(after).toMatch(/position:\s*absolute/);
      expect(after).toMatch(/width:\s*var\(--pretable-header-target-width\)/);
      // Never under 24px, and as tall as the header allows up to 44.
      expect(after).toMatch(
        /height:\s*clamp\(24px, calc\(var\(--pretable-header-height\) - 1px\), 44px\)/,
      );
      // Anchored to the trailing edge like the funnel's, so the two boxes abut
      // instead of overlapping: the menu's ends exactly where the funnel's hit
      // area begins, and both slots move by what the boxes gain.
      expect(after).toMatch(
        /right:\s*calc\(-1 \* var\(--pretable-header-target-grow\)\)/,
      );
      expect(after, "menu hit area must not be left-anchored").not.toMatch(
        /(^|[;{\s])left:/,
      );
    });
  });

  test("every grid.css rule selector is wrapped in :where()", () => {
    const css = fs.readFileSync(GRID_CSS, "utf8");
    const noComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
    const selectors = [...noComments.matchAll(/([^{}]+)\{/g)]
      .map((m) => m[1].trim())
      .filter(Boolean);
    expect(selectors.length).toBeGreaterThan(5);
    for (const sel of selectors) {
      if (/^@/.test(sel)) continue; // layer/media/supports/etc. block openers — not selectors
      expect(sel, `selector not wrapped in :where(): "${sel}"`).toMatch(
        /^:where\(/,
      );
    }
  });
});

describe("editor kit migration state precedence", () => {
  test("an inline validation message cannot squeeze the field into a horizontal sliver", () => {
    const css = strippedCss();
    expect(
      rulesSelecting(css, (s) =>
        s.includes("[data-pretable-cell][data-pretable-edit-status]"),
      )
        .map((r) => r[2])
        .join(""),
    ).toMatch(/flex-direction:\s*column/);
  });
  test("focused invalid input and textarea retain the error outline", () => {
    const css = strippedCss();
    const plain = css.replace(forcedColorsBlock(css), "");
    const focus = plain.lastIndexOf("[data-pretable-text-input]:focus-visible");
    const invalid = plain.lastIndexOf(
      '.pretable-cell-editor[aria-invalid="true"]',
    );
    expect(invalid).toBeGreaterThan(focus);
    expect(plain).toContain("[data-pretable-textarea]:focus-visible");
  });
  test("textarea has a native field box and editor geometry resets its radius", () => {
    const css = strippedCss();
    expect(
      rulesSelecting(
        css,
        (s) => s.trim() === ":where([data-pretable-textarea])",
      )
        .map((r) => r[2])
        .join(""),
    ).toMatch(/box-sizing:\s*border-box/);
    expect(
      rulesSelecting(css, (s) => s.trim() === ":where(.pretable-cell-editor)")
        .map((r) => r[2])
        .join(""),
    ).toMatch(/border-radius:\s*0/);
  });
  test("calendar cursor and disabled states survive forced colors independently of selection", () => {
    const css = strippedCss();
    const forced = forcedColorsBlock(css);
    expect(
      rulesSelecting(forced, (s) => s.includes("[data-pretable-date-active]"))
        .map((r) => r[2])
        .join(""),
    ).toMatch(/outline:\s*2px solid/);
    expect(
      rulesSelecting(forced, (s) =>
        s.includes('[data-pretable-date-day][aria-disabled="true"]'),
      )
        .map((r) => r[2])
        .join(""),
    ).toMatch(/color:\s*GrayText/);
    expect(
      rulesSelecting(
        css,
        (s) =>
          s.includes("[data-pretable-date-day]:hover") &&
          !s.includes(':not([aria-disabled="true"])'),
      ),
    ).toHaveLength(0);
  });
  test("number action hover excludes disabled kit controls", () => {
    const css = strippedCss();
    expect(
      rulesSelecting(
        css,
        (s) =>
          s.includes("data-pretable-number-steppers") &&
          s.includes(":hover") &&
          !s.includes(":not(:disabled)"),
      ),
    ).toHaveLength(0);
  });
});

test("editor state rules preserve boolean placement and system-painted action controls", () => {
  const css = strippedCss();
  const plain = css.replace(forcedColorsBlock(css), "");
  const layout = rulesSelecting(
    css,
    (s) =>
      s.includes("[data-pretable-cell][data-pretable-edit-status]") &&
      !s.includes(" > "),
  );
  expect(
    layout.every((r) => r[1].includes(":has(.pretable-cell-editor)")),
  ).toBe(true);
  expect(
    rulesSelecting(plain, (s) =>
      s.includes("[data-pretable-textarea]:disabled"),
    )
      .map((r) => r[2])
      .join(""),
  ).toMatch(/color:\s*var\(--pretable-text-dim\)/);
  const forced = forcedColorsBlock(css);
  expect(
    rulesSelecting(forced, (s) =>
      s.includes("[data-pretable-number-increment]"),
    )
      .map((r) => r[2])
      .join(""),
  ).toMatch(/background-color:\s*Canvas/);
  expect(
    rulesSelecting(
      forced,
      (s) => s.trim() === ":where([data-pretable-date-day])",
    )
      .map((r) => r[2])
      .join(""),
  ).toMatch(/box-shadow:\s*none/);
  expect(
    rulesSelecting(
      css,
      (s) => s.trim() === ":where([data-pretable-edit-error])",
    )
      .map((r) => r[2])
      .join(""),
  ).toMatch(/white-space:\s*nowrap/);
});

describe("batch review", () => {
  const css = strippedCss();
  test("draft corners mirror and leave room for the focus ring", () => {
    const marker = rulesSelecting(
      css,
      (s) => s.includes("[data-pretable-batch-draft]") && s.includes("::after"),
    )
      .map((r) => r[2])
      .join("");
    expect(marker).toMatch(/position:\s*absolute/);
    expect(marker).toMatch(/inset-inline-end:/);
    expect(marker).toMatch(/pointer-events:\s*none/);
    expect(marker).not.toMatch(/box-shadow:/);
  });
  test("the review panel scrolls independently and controls meet coarse target sizes", () => {
    const panel = rulesSelecting(css, (s) =>
      s.includes("[data-pretable-batch-review]"),
    )
      .map((r) => r[2])
      .join("");
    expect(panel).toMatch(/overflow(?:-y)?:\s*auto/);
    const coarse = css
      .split("@media (pointer: coarse)")
      .slice(1)
      .map((block) => block.split("@media")[0])
      .join("\n");
    expect(
      rulesSelecting(
        coarse,
        (s) =>
          s.includes("[data-pretable-batch-tools]") && s.includes("button"),
      )
        .map((r) => r[2])
        .join(""),
    ).toMatch(/min-block-size:\s*44px/);
  });
});
