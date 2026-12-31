import { readFileSync } from "node:fs";

import { devices, expect, test, type Page } from "@playwright/test";

import {
  expectClearHitAreas,
  headerRuns,
  LABEL_TARGET_GRIDS,
  revealHeaderButtons,
  waitForGridReady,
} from "./helpers";

/**
 * The header's label, arrow and hit areas where `header-end-align.spec.ts` and
 * `grid-touch-targets.spec.ts` do not look: right-to-left text set by the CSS
 * property alone, sorted columns too narrow for their arrow, the last column,
 * and the themes this site does not use.
 */
const FIXTURE = "/fixtures/header-label-targets";
const GRIDS = LABEL_TARGET_GRIDS;
type Grid = (typeof GRIDS)[number];

const DIRECTIONS = ["ltr", "dir attribute", "CSS direction"] as const;

async function setDirection(page: Page, how: (typeof DIRECTIONS)[number]) {
  await page.evaluate((how) => {
    const root = document.documentElement;
    root.removeAttribute("dir");
    root.style.direction = how === "CSS direction" ? "rtl" : "";
    if (how === "dir attribute") root.dir = "rtl";
  }, how);
  // The case is void if some element carries the attribute after all.
  if (how === "CSS direction")
    expect(
      await page
        .locator("#w208-both")
        .evaluate((el) => [
          el.closest("[dir]"),
          el.querySelector("[dir]"),
          getComputedStyle(el).direction,
        ]),
    ).toEqual([null, null, "rtl"]);
}

/** The theme's own file, last in the page, as if the site had chosen it. */
async function useTheme(page: Page, theme: "excel" | "material") {
  const css = new URL(
    `../../../packages/ui/themes/${theme}.css`,
    import.meta.url,
  );
  await page.addStyleTag({ content: readFileSync(css, "utf8") });
  await expect(page.locator("#w208-both [data-pretable-header-cell]").first())
    // Neither theme's header has the default theme's size.
    .toHaveCSS("font-size", theme === "excel" ? "13px" : "14px");
}

/** The room between each header's visible label and the nearest hit area. */
async function labelGaps(page: Page, scope: string) {
  return page
    .locator(`${scope} [data-pretable-header-cell]`)
    .evaluateAll((cells) =>
      cells.flatMap((cell) => {
        const text = document
          .createTreeWalker(cell, NodeFilter.SHOW_TEXT)
          .nextNode()!;
        const range = document.createRange();
        range.selectNodeContents(text);
        const full = range.getBoundingClientRect();
        const clip = text.parentElement!.getBoundingClientRect();
        const left = Math.max(full.left, clip.left);
        const right = Math.min(full.right, clip.right);
        if (right - left < 0.05) return [];
        const gaps = [
          ...cell.nextElementSibling!.querySelectorAll(
            "[data-pretable-filter-funnel], [data-pretable-column-menu-button]",
          ),
        ].map((button) => {
          const drawn = button.getBoundingClientRect();
          const after = getComputedStyle(button, "::after");
          const own = after.content !== "none";
          const end = own ? drawn.right - parseFloat(after.right) : drawn.right;
          const start = own ? end - parseFloat(after.width) : drawn.left;
          return Math.max(left - end, start - right);
        });
        return [
          {
            id: cell.getAttribute("data-pretable-column-id")!,
            gap: Math.min(...gaps),
          },
        ];
      }),
    );
}

/** A header's arrow as it paints, its hit areas, and the room inside it. */
const arrowIn = (page: Page, scope: string, id: string) =>
  page
    .locator(
      `${scope} [data-pretable-header-cell][data-pretable-column-id=${id}]`,
    )
    .evaluate((cell) => {
      const box = cell.querySelector("strong")!.getBoundingClientRect();
      const clips =
        getComputedStyle(cell.querySelector("strong")!).overflowX !== "visible";
      const style = getComputedStyle(cell);
      const parts = [
        ...cell.querySelectorAll(
          "[data-pretable-sort-indicator] svg, [data-pretable-sort-priority]",
        ),
      ].map((part) => {
        const { left, right } = part.getBoundingClientRect();
        const from = clips ? Math.max(left, box.left) : left;
        const to = clips ? Math.min(right, box.right) : right;
        return { from, to: Math.max(from, to), width: right - left };
      });
      return {
        parts,
        room:
          cell.clientWidth -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight),
        targets: [
          ...cell.nextElementSibling!.querySelectorAll(
            "[data-pretable-filter-funnel], [data-pretable-column-menu-button]",
          ),
        ].map((button) => {
          const drawn = button.getBoundingClientRect();
          const after = getComputedStyle(button, "::after");
          if (after.content === "none")
            return { left: drawn.left, right: drawn.right };
          const right = drawn.right - parseFloat(after.right);
          return { left: right - parseFloat(after.width), right };
        }),
      };
    });

/** Fails unless the arrow is whole and clear, or has no room and is not drawn. */
async function expectClearArrow(page: Page, scope: string, id: string) {
  const seen = await arrowIn(page, scope, id);
  const where = `${scope} ${id}: ${JSON.stringify(seen)}`;
  expect(seen.parts.length, where).toBeGreaterThan(0);
  expect(seen.targets.length, where).toBeGreaterThan(0);
  for (const { from, to, width } of seen.parts) {
    const drawn = to - from;
    if (drawn > 0.05) {
      expect(drawn, where).toBeCloseTo(width, 1);
      for (const target of seen.targets)
        expect(
          Math.min(to, target.right) - Math.max(from, target.left),
          where,
        ).toBeLessThanOrEqual(0.05);
    } else if (seen.parts.length === 1) {
      // Only for want of room.
      expect(seen.room, where).toBeLessThanOrEqual(width + 0.05);
    }
  }
  return seen.parts[0]!.to - seen.parts[0]!.from > 0.05;
}

/** By a DOM click: some of these columns have no pixel left to press. */
async function sort(page: Page, scope: string, id: string, shiftKey = false) {
  const header = page.locator(
    `${scope} [data-pretable-header-cell][data-pretable-column-id=${id}]`,
  );
  await header.evaluate(
    (el, shiftKey) =>
      el.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true, shiftKey }),
      ),
    shiftKey,
  );
  await expect(header).toHaveAttribute("aria-sort", "descending");
}

const COLUMN_IDS = ["start", "center", "end"];

for (const pointer of ["mouse", "finger"] as const)
  test.describe(`with a ${pointer}`, () => {
    if (pointer === "finger") {
      const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } =
        devices["iPhone 13"];
      test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });
    }
    test.beforeEach(async ({ page }) => {
      test.setTimeout(120_000);
      await page.goto(FIXTURE, { waitUntil: "domcontentloaded" });
      await waitForGridReady(page, "#last-center");
      expect(
        await page.evaluate(() => matchMedia("(pointer: coarse)").matches),
      ).toBe(pointer === "finger");
    });

    const show = async (page: Page, scope: string) => {
      if (pointer === "mouse") await revealHeaderButtons(page, scope);
    };
    /** The least a hit area may be, the same in every theme. */
    const smallest = ({ width, buttons }: Grid) => {
      const both = buttons === "both";
      return (owner: "filter" | "menu") =>
        pointer === "mouse"
          ? owner === "menu" || (both && width === 40)
            ? 18
            : 24
          : both
            ? ({ 40: 20, 208: 44 }[width] ?? 24)
            : width >= 164
              ? 44
              : 24;
    };

    test("no label runs under a hit area when only CSS sets rtl", async ({
      page,
    }) => {
      await setDirection(page, "CSS direction");
      for (const grid of GRIDS) {
        const scope = `#w${grid.width}-${grid.buttons}`;
        await show(page, scope);
        await expectClearHitAreas(page, scope, smallest(grid));
      }
    });

    test("the last column's label stands as far off a hit area as any", async ({
      page,
    }) => {
      for (const how of DIRECTIONS) {
        await setDirection(page, how);
        for (const scope of ["#w120-both", "#last-start", "#last-center"]) {
          await show(page, scope);
          const gaps = await labelGaps(page, scope);
          expect(gaps).toHaveLength(3);
          for (const { id, gap } of gaps)
            // In left-to-right text the end-aligned label's buttons are on the
            // other side, flush with the edge, and it starts where they stop.
            expect(gap, `${how} ${scope} ${id}`).toBeCloseTo(
              how === "ltr" && id === "end" ? 0 : 1,
              1,
            );
        }
      }
    });

    test("a sort arrow is whole and clear of the buttons, or not drawn", async ({
      page,
    }) => {
      for (const grid of GRIDS.filter(({ width }) => width <= 96)) {
        const scope = `#w${grid.width}-${grid.buttons}`;
        for (const id of COLUMN_IDS) {
          await setDirection(page, "ltr");
          await sort(page, scope, id);
          for (const how of DIRECTIONS) {
            // First, because it moves the grid out from under the mouse.
            await setDirection(page, how);
            await show(page, scope);
            const drawn = await expectClearArrow(page, scope, id);
            if (grid.width !== 60)
              expect(drawn, `${how} ${scope} ${id}`).toBe(grid.width === 96);
          }
        }
        // Three keys at once: each arrow has its priority beside it.
        await setDirection(page, "ltr");
        for (const id of COLUMN_IDS.slice(0, 2))
          await sort(page, scope, id, true);
        for (const how of DIRECTIONS) {
          await setDirection(page, how);
          await show(page, scope);
          for (const id of COLUMN_IDS) await expectClearArrow(page, scope, id);
        }
      }
    });

    for (const theme of ["excel", "material"] as const)
      test(`labels and arrows are clear in the ${theme} theme`, async ({
        page,
      }) => {
        await useTheme(page, theme);
        for (const grid of GRIDS.filter(({ width }) => width !== 120)) {
          const scope = `#w${grid.width}-${grid.buttons}`;
          await setDirection(page, "ltr");
          await show(page, scope);
          await expectClearHitAreas(page, scope, smallest(grid));
          await setDirection(page, "CSS direction");
          await show(page, scope);
          await expectClearHitAreas(page, scope, smallest(grid));
          if (grid.width > 96) continue;
          await setDirection(page, "ltr");
          await show(page, scope);
          for (const id of COLUMN_IDS) {
            await sort(page, scope, id);
            await expectClearArrow(page, scope, id);
          }
        }
      });
  });

test("a narrow sorted column shows its arrow until the buttons do", async ({
  page,
}) => {
  await page.goto(FIXTURE, { waitUntil: "domcontentloaded" });
  await waitForGridReady(page, "#last-center");
  const scope = "#w40-both";
  for (const id of COLUMN_IDS) {
    await sort(page, scope, id);
    await page.mouse.move(1, 1);
    const drawn = async () => {
      const [arrow] = (await arrowIn(page, scope, id)).parts;
      return [arrow!.to - arrow!.from, arrow!.width].map(Math.round);
    };
    await expect.poll(drawn, id).toEqual([14, 14]);
    await revealHeaderButtons(page, scope);
    expect(await drawn(), id).toEqual([0, 14]);
  }
});

// Group checkboxes make a grid lay its columns out logically, so its header
// mirrors with the text, and its buttons and their hit areas with it.
for (const how of ["dir attribute", "CSS direction"])
  test(`a mirrored header is clear of its hit areas, ${how}`, async ({
    page,
  }) => {
    await page.goto("/fixtures/header-end-align", {
      waitUntil: "domcontentloaded",
    });
    await waitForGridReady(page, "#mirrored");
    if (how === "CSS direction")
      await page.locator("#mirrored").evaluate((el) => {
        el.removeAttribute("dir");
        el.style.direction = "rtl";
      });
    await revealHeaderButtons(page, "#mirrored");
    for (const id of ["wide", "qty", "narrow"]) {
      const { runs, label } = await headerRuns(
        page.locator(
          `#mirrored [data-pretable-header-cell][data-pretable-column-id=${id}]`,
        ),
      );
      const where = `${id}: ${JSON.stringify({ runs, label })}`;
      expect(label.right, where).toBeGreaterThan(label.left);
      const buttons = runs.filter((run) => /filter|menu/.test(run.owner));
      // The menu is next to the edge, on the right, and the filter beside it.
      expect(
        buttons.map((run) => run.owner),
        where,
      ).toEqual(["filter", "menu"]);
      expect(buttons[0]!.to - buttons[0]!.from, where).toBeGreaterThan(23);
      expect(label.right - buttons[0]!.from, where).toBeLessThanOrEqual(1);
    }
  });
