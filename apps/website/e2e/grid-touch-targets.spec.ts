import { expect, test, type Locator, type Page } from "@playwright/test";

import { waitForGridReady } from "./helpers";

/**
 * How large the grid's own controls are to a finger, measured by hit test.
 *
 * The unit test beside the stylesheet
 * (`packages/ui/src/__tests__/control-accessibility.test.ts`) reads the rules.
 * This reads the result: most targets are a transparent `::after`, which only
 * `elementFromPoint` can measure, and which an ancestor's overflow or a
 * neighbour's own pseudo-element can cut down without any rule changing.
 */

const TOUCH = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
};

/** Loads a docs page and waits for its first example, which mounts lazily. */
async function openExample(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(async () => {
    await page.evaluate(() => window.scrollBy(0, 200));
    expect(
      await page.locator("[data-pretable-scroll-viewport]").count(),
    ).toBeGreaterThan(0);
  }).toPass({ timeout: 20_000 });
  await waitForGridReady(page);
}

/** The run of points, out from the centre, that still land on the control. */
async function hitArea(control: Locator) {
  await expect(control).toBeVisible();
  return control.evaluate((el) => {
    el.scrollIntoView({ block: "center", inline: "nearest" });
    const box = el.getBoundingClientRect();
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    const owns = (x: number, y: number) => {
      const hit = document.elementFromPoint(x, y);
      return hit !== null && (hit === el || el.contains(hit));
    };
    const run = (dx: number, dy: number) => {
      let n = 0;
      while (n < 100 && owns(cx + dx * (n + 0.5), cy + dy * (n + 0.5)))
        n += 0.5;
      return n;
    };
    if (!owns(cx, cy)) return { width: 0, height: 0, drawn: box.width };
    return {
      width: run(1, 0) + run(-1, 0),
      height: run(0, 1) + run(0, -1),
      drawn: box.width,
    };
  });
}

/** A half-pixel step cannot resolve finer than this against subpixel edges. */
const NEARLY_44 = 42.5;

test.describe("touch", () => {
  test.use(TOUCH);

  test("the emulated device has a coarse pointer", async ({ page }) => {
    await page.goto("/docs/grid/tool-panel");
    expect(
      await page.evaluate(() => matchMedia("(pointer: coarse)").matches),
    ).toBe(true);
  });

  test("tool panel controls are 44px targets that do not overlap", async ({
    page,
  }) => {
    await openExample(page, "/docs/grid/tool-panel");
    const row = page.locator("[data-pretable-tool-column-row]").nth(1);
    for (const control of [
      page.locator("[data-pretable-tool-tab]").first(),
      page.locator("[data-pretable-tool-search]").first(),
      row.locator("[data-pretable-tool-row-grip]"),
      row.locator("[data-pretable-checkbox]"),
      row.locator("[data-pretable-tool-row-menu-button]"),
    ]) {
      // Each measures 44 on its own axis run, so a neighbour whose hit area
      // reached into this one would show up as a short run here.
      const hit = await hitArea(control);
      expect(hit.width).toBeGreaterThanOrEqual(NEARLY_44);
      expect(hit.height).toBeGreaterThanOrEqual(NEARLY_44);
    }
    // The hit area grew; the drawn box did not.
    expect((await hitArea(row.locator("[data-pretable-checkbox]"))).drawn).toBe(
      16,
    );
  });

  test("group arrows and chip removes are 44px targets", async ({ page }) => {
    await openExample(page, "/docs/grid/grouping");
    for (const selector of [
      "[data-pretable-group-twisty]",
      "[data-pretable-chip-remove]",
    ]) {
      const hit = await hitArea(page.locator(selector).first());
      expect(hit.width, selector).toBeGreaterThanOrEqual(NEARLY_44);
      expect(hit.height, selector).toBeGreaterThanOrEqual(NEARLY_44);
      expect(hit.drawn, selector).toBe(14);
    }
  });

  test("a funnel is at least 24px wide and as tall as its header", async ({
    page,
  }) => {
    await openExample(page, "/docs/grid/filtering");
    const funnel = page.locator("[data-pretable-filter-funnel]").first();
    const hit = await hitArea(funnel);
    expect(hit.width).toBeGreaterThanOrEqual(23);
    expect(hit.height).toBeGreaterThanOrEqual(NEARLY_44);

    await funnel.click();
    const operator = page.locator("[data-pretable-filter-operator]");
    const operatorHit = await hitArea(operator);
    expect(operatorHit.height).toBeGreaterThanOrEqual(NEARLY_44);
    await expect(operator).toHaveCSS("font-size", "16px");
    await expect(page.locator("[data-pretable-filter-value]")).toHaveCSS(
      "font-size",
      "16px",
    );
  });

  test("a cell editor sets 16px text and still fits its row", async ({
    page,
  }) => {
    await openExample(page, "/docs/grid/editing");
    const cell = page
      .locator("[data-pretable-row] [data-pretable-cell]")
      .first();
    await cell.scrollIntoViewIfNeeded();
    const before = await cell.boundingBox();
    await cell.dblclick();
    const editor = cell.locator("input");
    await expect(editor).toBeFocused();
    await expect(editor).toHaveCSS("font-size", "16px");
    const [cellBox, editorBox] = [
      await cell.boundingBox(),
      await editor.boundingBox(),
    ];
    expect(cellBox!.height).toBe(before!.height);
    expect(editorBox!.height).toBeLessThanOrEqual(cellBox!.height);
  });
});

test.describe("mouse", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("a fine pointer keeps the compact controls", async ({ page }) => {
    await openExample(page, "/docs/grid/tool-panel");
    const row = page.locator("[data-pretable-tool-column-row]").nth(1);
    const search = page.locator("[data-pretable-tool-search]").first();
    await expect(search).toHaveCSS("font-size", "14px");
    expect((await search.boundingBox())!.height).toBeLessThan(40);
    const checkbox = await hitArea(row.locator("[data-pretable-checkbox]"));
    expect(checkbox.width).toBeLessThanOrEqual(17);
    const tab = await page
      .locator("[data-pretable-tool-tab]")
      .first()
      .boundingBox();
    expect(tab!.width).toBe(28);
  });
});
