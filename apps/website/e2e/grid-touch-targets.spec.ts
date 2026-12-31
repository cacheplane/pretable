import { expect, test, type Locator, type Page } from "@playwright/test";

import {
  expectClearHitAreas,
  headerRuns,
  isMobileUnlessFirefox,
  LABEL_TARGET_GRIDS,
  waitForGridReady,
} from "./helpers";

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
  isMobile: isMobileUnlessFirefox,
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

  // One target per button, then the pixels of the column left to sort by.
  for (const [width, buttons, target] of [
    [96, "both", 24],
    [188, "both", 34],
    [220, "both", 44],
    [96, "filter", 24],
    [188, "filter", 44],
  ] as const) {
    test(`header hit areas share a ${width}px column, ${buttons}`, async ({
      page,
    }) => {
      await page.goto("/fixtures/header-touch");
      const scope = `#widths-${width}-${buttons}`;
      await waitForGridReady(page, scope);
      for (const id of ["bravo", "charlie"]) {
        const header = page.locator(
          `${scope} [data-pretable-header-cell][data-pretable-column-id="${id}"]`,
        );
        const { runs, label } = await headerRuns(header);
        const where = `${scope} ${id}: ${JSON.stringify({ runs, label })}`;
        // Each owner holds one unbroken run, so nothing cuts into anything.
        const order =
          id === "bravo"
            ? ["sort", "menu", "filter", "sort"]
            : ["menu", "filter", "sort"];
        expect(
          runs.map((run) => run.owner),
          where,
        ).toEqual(
          order.filter((owner) => owner !== "menu" || buttons === "both"),
        );
        for (const run of runs)
          if (run.owner !== "sort")
            expect(
              Math.abs(run.to - run.from - target),
              where,
            ).toBeLessThanOrEqual(1);
        // The whole label sorts.
        expect(
          runs.some(
            (run) =>
              run.owner === "sort" &&
              run.from <= label.left + 0.5 &&
              run.to >= label.right - 0.5,
          ),
          where,
        ).toBe(true);
        expect(label.cut, where).toBe(false);
        // 120, less the column's border and a pixel of edge rounding.
        if (target > 24)
          expect(
            runs
              .filter((run) => run.owner === "sort")
              .reduce((sum, run) => sum + run.to - run.from, 0),
            where,
          ).toBeGreaterThanOrEqual(118);

        const box = (await header.boundingBox())!;
        await page.touchscreen.tap(
          box.x + (label.left + label.right) / 2,
          box.y + box.height / 2,
        );
        await expect(header).toHaveAttribute("aria-sort", /scending/);
      }
    });
  }

  // What each button had before labels made room for it, in px.
  const TARGET = {
    one: { 40: 24, 60: 24, 96: 24, 120: 24, 164: 44, 208: 44 },
    both: { 40: 20, 60: 24, 96: 24, 120: 24, 164: 24, 208: 44 },
  } as Record<string, Record<number, number>>;
  for (const dir of ["ltr", "rtl"])
    test(`no label runs under a hit area, ${dir}`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.goto("/fixtures/header-label-targets");
      await waitForGridReady(page, "#w208-both");
      await page.evaluate((d) => (document.documentElement.dir = d), dir);
      for (const { width, buttons } of LABEL_TARGET_GRIDS)
        await expectClearHitAreas(
          page,
          `#w${width}-${buttons}`,
          () => TARGET[buttons === "both" ? "both" : "one"]![width]!,
        );
    });

  test("a boolean cell is the target, not its checkbox", async ({ page }) => {
    await page.goto("/fixtures/header-touch");
    await waitForGridReady(page, "#booleans");
    const cell = (id: string) =>
      page
        .locator(
          `#booleans [data-pretable-cell][data-pretable-column-id="${id}"]`,
        )
        .first();
    const activated = page.locator("#activated");
    const done = cell("done");
    const box = done.locator("[data-pretable-checkbox]");
    await box.scrollIntoViewIfNeeded();
    // WebKit drops a tap that comes right after a scroll, on any element. Get
    // past that on a plain cell, so the taps below are each sent once.
    await expect(async () => {
      await cell("alpha").tap();
      await expect(activated).not.toHaveText("0", { timeout: 250 });
    }).toPass({ timeout: 10_000 });
    const start = Number(await activated.textContent());
    const beside = async (id: string) => {
      const at = (await cell(id)
        .locator("[data-pretable-checkbox]")
        .boundingBox())!;
      await page.touchscreen.tap(at.x + at.width + 10, at.y + at.height / 2);
    };

    await expect(box).toHaveAttribute("aria-checked", "false");
    await beside("done");
    await expect(done).toHaveAttribute("data-pretable-focused", "true");
    await expect(activated).toHaveText(String(start + 1));
    await expect(box).toHaveAttribute("aria-checked", "false");
    await box.tap();
    await expect(box).toHaveAttribute("aria-checked", "true");

    // Read-only, so the button is disabled and sends no click of its own.
    const before = Number(await activated.textContent());
    await beside("locked");
    await expect(activated).toHaveText(String(before + 1));
    await expect(cell("locked")).toHaveAttribute(
      "data-pretable-focused",
      "true",
    );

    // The row-select cell does nothing else, so its checkbox keeps the room.
    const select = page.locator("#booleans [data-pretable-row-select]").first();
    expect((await hitArea(select)).height).toBeGreaterThanOrEqual(NEARLY_44);
  });

  test("a popover taller than the room above keeps its top on screen", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 240 });
    await page.goto("/fixtures/header-touch");
    const scope = "#widths-220-filter";
    await waitForGridReady(page, scope);
    const funnel = page
      .locator(`${scope} [data-pretable-filter-funnel]`)
      .first();
    await funnel.evaluate((el) =>
      window.scrollBy({
        top: el.getBoundingClientRect().top - 160,
        behavior: "instant",
      }),
    );
    await funnel.click();
    const menu = page.locator("[data-pretable-filter-menu]");
    await expect(menu).toBeVisible();
    const box = (await menu.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(7);
    expect(box.y + box.height).toBeLessThan(160);
    // It really is too tall for the room, and what is cut can be scrolled to.
    expect(
      await menu.evaluate((el) => el.scrollHeight - el.clientHeight),
    ).toBeGreaterThan(10);
    await menu.getByRole("button", { name: /clear/i }).scrollIntoViewIfNeeded();
    await expect(menu.getByRole("button", { name: /clear/i })).toBeInViewport();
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
