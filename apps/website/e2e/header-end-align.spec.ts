import { devices, expect, test, type Page } from "@playwright/test";

import {
  endAlignedHeaders,
  expectClearHitAreas,
  expectClearLabels,
  headerRuns,
  isMobileUnlessFirefox,
  LABEL_TARGET_GRIDS,
  revealHeaderButtons,
  waitForGridReady,
} from "./helpers";

/**
 * The filter and menu buttons of an end-aligned header sit on the label's empty
 * side. Whatever the alignment, a label with no room truncates instead of being
 * covered, and no button reaches into the next header.
 *
 * The fixture's columns are the combinations: a label with room, one that just
 * fits, one that must truncate, one narrower than its controls, and one with a
 * menu but no filter. The second grid has no group panel, so no menus.
 */
const FIXTURE = "/fixtures/header-end-align";
const BOTH = "#menu-and-filter";
const FILTER = "#filter-only";

async function open(page: Page) {
  await page.goto(FIXTURE, { waitUntil: "domcontentloaded" });
  await waitForGridReady(page, BOTH);
  await waitForGridReady(page, FILTER);
}

/** Every header of a narrow grid: whole targets, inside their own column. */
async function expectNarrowHeaders(
  page: Page,
  scope: string,
  smallest: { filter: number; menu: number; resize: number },
) {
  for (const id of ["name", "wide", "qty", "narrow", "tiny"]) {
    const { runs, label } = await headerRuns(
      page.locator(
        `${scope} [data-pretable-header-cell][data-pretable-column-id="${id}"]`,
      ),
    );
    const where = `${scope} ${id}: ${JSON.stringify({ runs, label })}`;
    const width = (owner: string) =>
      runs
        .filter((run) => run.owner === owner)
        .reduce((sum, run) => sum + run.to - run.from, 0);
    expect(width("foreign"), where).toBe(0);
    expect(width("filter"), where).toBeGreaterThanOrEqual(smallest.filter);
    expect(width("menu"), where).toBeGreaterThanOrEqual(smallest.menu);
    expect(width("resize"), where).toBeGreaterThanOrEqual(smallest.resize);
    // No hit area is over any of the label that paints. A run's leading edge is
    // rounded out by up to a pixel.
    if (label.right > label.left)
      for (const run of runs)
        if (run.owner === "filter" || run.owner === "menu")
          expect(
            Math.min(run.to, label.right) - Math.max(run.from, label.left),
            where,
          ).toBeLessThanOrEqual(1);
  }
}

async function headers(page: Page, scope: string) {
  const list = await endAlignedHeaders(page, scope);
  expectClearLabels(list, scope);
  return Object.fromEntries(list.map((header) => [header.id, header]));
}

test.describe("with a mouse", () => {
  test("no button covers a label, and only a label without room is cut", async ({
    page,
  }) => {
    await open(page);
    for (const [scope, cut] of [
      [BOTH, { wide: false, qty: false, narrow: true, tiny: true }],
      [FILTER, { wide: false, qty: false, narrow: false, tiny: true }],
    ] as const) {
      await page.mouse.move(1, 1);
      const rest = Object.fromEntries(
        (await endAlignedHeaders(page, scope)).map((h) => [h.id, h]),
      );
      await revealHeaderButtons(page, scope);
      const shown = await headers(page, scope);
      for (const [id, expected] of Object.entries(cut)) {
        expect(shown[id]!.cut, `${scope} ${id}`).toBe(expected);
        expect(shown[id]!.ellipsis).toBe(true);
        // Truncating takes the label's start. Its end never moves, and at rest
        // it has the whole column.
        if (!expected) expect(shown[id]!.label).toEqual(rest[id]!.label);
        if (id !== "tiny") expect(rest[id]!.cut, `${id} at rest`).toBe(false);
      }
    }
    // A column with only one of the two gives up room for only one.
    await revealHeaderButtons(page, BOTH);
    const both = await headers(page, BOTH);
    expect(both.only!.buttons).toHaveLength(1);
    expect(both.only!.buttons[0]!.left - both.only!.cell.left).toBeCloseTo(6);
    expect(both.qty!.buttons).toHaveLength(2);
  });

  test("the label lines up with the digits under it", async ({ page }) => {
    await open(page);
    await revealHeaderButtons(page, FILTER);
    const { wide } = await headers(page, FILTER);
    const digits = await page
      .locator(`${FILTER} [data-pretable-cell][data-pretable-column-id="wide"]`)
      .first()
      .evaluate((cell) => {
        const range = document.createRange();
        range.selectNodeContents(cell);
        return range.getBoundingClientRect().right;
      });
    expect(Math.abs(wide!.label.right - digits)).toBeLessThanOrEqual(1);
  });

  test("a sorted column keeps its arrow clear of the buttons too", async ({
    page,
  }) => {
    await open(page);
    for (const id of ["wide", "qty", "narrow"]) {
      const header = page.locator(
        `${BOTH} [data-pretable-header-cell][data-pretable-column-id="${id}"]`,
      );
      // Aimed at the end of the label, which a button used to cover.
      const box = (await endAlignedHeaders(page, BOTH)).find(
        (h) => h.id === id,
      )!;
      const { y, height } = (await header.boundingBox())!;
      await page.mouse.click(box.label.right - 3, y + height / 2);
      await expect(header).toHaveAttribute("aria-sort", "descending");
      await revealHeaderButtons(page, BOTH);
      const sorted = (await headers(page, BOTH))[id]!;
      expect(sorted.arrow!.right - sorted.arrow!.left).toBeGreaterThan(5);
      expect(sorted.arrow!.right).toBeLessThan(sorted.cell.right);
      expect(sorted.cut, id).toBe(id !== "wide");
    }
  });

  test("an active filter keeps its room after the pointer leaves", async ({
    page,
  }) => {
    await open(page);
    await page.getByRole("button", { name: "Filter Quantity" }).first().click();
    await page.locator("[data-pretable-filter-value]").fill("3");
    await page.keyboard.press("Escape");
    await page.mouse.move(1, 1);
    // Past the fade, so what still shows is showing on purpose.
    await expect(
      page.locator(
        `${BOTH} [data-pretable-filter-funnel][data-pretable-column-id="wide"]`,
      ),
    ).toHaveCSS("opacity", "0");
    const funnel = page.locator(
      `${BOTH} [data-pretable-filter-funnel][data-pretable-column-id="narrow"]`,
    );
    await expect(funnel).toHaveAttribute("data-pretable-filter-active", "true");
    const lit = (await endAlignedHeaders(page, BOTH)).filter(
      (header) => header.buttons.length > 0,
    );
    expect(lit.map((header) => header.id)).toEqual(["narrow"]);
    expectClearLabels(lit, BOTH);
    expect(lit[0]!.cut).toBe(true);
  });

  test("in narrow columns no button leaves its header or covers a label", async ({
    page,
  }) => {
    await open(page);
    const start = '[data-pretable-header-cell][data-pretable-column-id="name"]';
    for (const scope of ["#narrow-both", "#narrow-filter"]) {
      await waitForGridReady(page, scope);
      const rest = await headerRuns(page.locator(`${scope} ${start}`));
      expect(rest.label.cut, `${scope} at rest`).toBe(false);
      await revealHeaderButtons(page, scope);
      const both = scope === "#narrow-both";
      await expectNarrowHeaders(page, scope, {
        filter: 17,
        menu: both ? 17 : 0,
        resize: 3,
      });
      const shown = await headerRuns(page.locator(`${scope} ${start}`));
      // One button leaves this label room; two do not.
      expect(shown.label.cut, scope).toBe(both);
      expect(shown.label.left).toBe(rest.label.left);
    }
  });

  for (const dir of ["ltr", "rtl"])
    test(`no label runs under a hit area, ${dir}`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.goto("/fixtures/header-label-targets");
      await waitForGridReady(page, "#w208-both");
      await page.evaluate((d) => (document.documentElement.dir = d), dir);
      for (const { width, buttons } of LABEL_TARGET_GRIDS) {
        const scope = `#w${width}-${buttons}`;
        await revealHeaderButtons(page, scope);
        await expectClearHitAreas(page, scope, (owner) =>
          owner === "menu" || (buttons === "both" && width === 40) ? 18 : 24,
        );
      }
    });

  test("a start-aligned header does not move", async ({ page }) => {
    await open(page);
    await revealHeaderButtons(page, BOTH);
    const seen = await page
      .locator(`${BOTH} [data-pretable-header-cell]`)
      .first()
      .evaluate((cell) => {
        const box = cell.getBoundingClientRect();
        const label = cell.querySelector("span")!.getBoundingClientRect();
        return {
          label: label.left - box.left,
          buttons: [...cell.nextElementSibling!.querySelectorAll("button")].map(
            (button) => button.getBoundingClientRect().left - box.right,
          ),
        };
      });
    expect(seen).toEqual({ label: 16, buttons: [-22, -46] });
  });
});

// Most grids keep physical columns in right-to-left text. One that checks rows
// by group mirrors its columns, and its header with them.
for (const scope of [BOTH, "#mirrored"]) {
  test(`right to left, the labels of ${scope} stay clear`, async ({ page }) => {
    await open(page);
    await page.evaluate(() => (document.documentElement.dir = "rtl"));
    await waitForGridReady(page, scope);
    await revealHeaderButtons(page, scope);
    const seen = await headers(page, scope);
    expect(seen.qty!.buttons).toHaveLength(2);
    // Mirrored columns put the buttons on the right, away from the label.
    if (scope !== BOTH)
      expect(seen.qty!.buttons[0]!.left).toBeGreaterThan(seen.qty!.label.right);
  });
}

test.describe("with a finger", () => {
  const { viewport, userAgent, deviceScaleFactor, hasTouch } =
    devices["iPhone 13"];
  test.use({
    viewport,
    userAgent,
    deviceScaleFactor,
    isMobile: isMobileUnlessFirefox,
    hasTouch,
  });

  test("the buttons always show, and never over a label", async ({ page }) => {
    await open(page);
    expect(
      await page.evaluate(() => matchMedia("(pointer: coarse)").matches),
    ).toBe(true);
    const both = await headers(page, BOTH);
    expect(both.qty!.cut).toBe(false);
    expect(both.narrow!.cut).toBe(true);
    await headers(page, FILTER);
    await expectNarrowHeaders(page, "#narrow-both", {
      filter: 19,
      menu: 19,
      resize: 0,
    });
    await expectNarrowHeaders(page, "#narrow-filter", {
      filter: 23,
      menu: 0,
      resize: 0,
    });
  });
});

// The home page is not special: a docs example gets this from the package.
for (const width of [1280, 390]) {
  test(`a docs example's labels are clear at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/docs/grid/tool-panel", { waitUntil: "domcontentloaded" });
    const scope = '[data-example-id="tool-panel-grouping"]';
    await page.locator(scope).scrollIntoViewIfNeeded();
    await waitForGridReady(page, scope);
    await revealHeaderButtons(page, scope);
    const seen = await headers(page, scope);
    expect(Object.keys(seen)).toEqual(["quantity", "marketValue"]);
    expect(seen.quantity!.buttons).toHaveLength(2);
    expect(seen.quantity!.cut).toBe(false);
  });
}
