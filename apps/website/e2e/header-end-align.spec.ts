import { devices, expect, test, type Page } from "@playwright/test";

import {
  endAlignedHeaders,
  expectClearLabels,
  revealHeaderButtons,
  waitForGridReady,
} from "./helpers";

/**
 * The filter and menu buttons of an end-aligned header sit on the label's empty
 * side, and a label with no room truncates instead of being covered.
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
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } =
    devices["iPhone 13"];
  test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

  test("the buttons always show, and never over a label", async ({ page }) => {
    await open(page);
    expect(
      await page.evaluate(() => matchMedia("(pointer: coarse)").matches),
    ).toBe(true);
    const both = await headers(page, BOTH);
    expect(both.qty!.cut).toBe(false);
    expect(both.narrow!.cut).toBe(true);
    await headers(page, FILTER);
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
