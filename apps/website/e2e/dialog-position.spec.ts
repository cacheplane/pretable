import { expect, test, type Page } from "@playwright/test";

import { waitForGridReady } from "./helpers";

/**
 * Where the grid's modal dialogs open on a page whose CSS reset has zeroed the
 * browser's own `margin: auto`. The site ships Tailwind's preflight, so every
 * docs page is such a page.
 *
 * Pivot details and Excel are centred by CSS. The range and fill dialogs are
 * placed by script, beside the button that opened them, or centred on a narrow
 * screen. The pivot drawer is pinned to the inline end.
 */
async function example(page: Page, path: string, id: string) {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  const scope = `[data-example-id="${id}"]`;
  await page.locator(scope).scrollIntoViewIfNeeded();
  await waitForGridReady(page, scope);
  return page.locator(scope);
}

const rect = (page: Page) =>
  page.locator("dialog[open]").evaluate((el) => {
    const { left, top, right, bottom } = el.getBoundingClientRect();
    return {
      left,
      top,
      right: document.documentElement.clientWidth - right,
      bottom: window.innerHeight - bottom,
    };
  });

async function expectCentred(page: Page) {
  await expect(page.locator("dialog[open]")).toBeVisible();
  await expect
    .poll(async () => {
      const { left, top, right, bottom } = await rect(page);
      return Math.max(Math.abs(left - right), Math.abs(top - bottom));
    })
    .toBeLessThanOrEqual(1);
  expect((await rect(page)).left).toBeGreaterThan(8);
}

for (const [width, height] of [
  [1280, 800],
  [390, 844],
] as const) {
  test.describe(`at ${width}x${height}`, () => {
    test.use({ viewport: { width, height } });

    test("pivot details open centred", async ({ page }) => {
      const figure = await example(
        page,
        "/docs/grid/pretable-surface",
        "local-pivot",
      );
      await figure.getByRole("button", { name: "Pivot", exact: true }).click();
      await figure
        .getByRole("gridcell", { name: /^West, Q2, Average/ })
        .press("Enter");
      await expectCentred(page);
    });

    test("Excel export opens centred", async ({ page }) => {
      const figure = await example(
        page,
        "/docs/grid/excel-export",
        "export-excel",
      );
      await figure
        .getByRole("button", { name: /export/i })
        .first()
        .click();
      await expectCentred(page);
    });

    for (const [id, name] of [
      ["range-editing", "Apply to selection"],
      ["fill-down", "Fill down"],
    ] as const) {
      test(`${id} opens ${width < 520 ? "centred" : "beside its button"}`, async ({
        page,
      }) => {
        const figure = await example(page, "/docs/grid/editing", id);
        const button = figure.getByRole("button", { name }).first();
        await button.click();
        if (width < 520) return expectCentred(page);
        await expect(page.locator("dialog[open]")).toBeVisible();
        await expect
          .poll(async () => {
            const dialog = (await page.locator("dialog[open]").boundingBox())!;
            const anchor = (await button.boundingBox())!;
            return Math.abs(
              dialog.x + dialog.width - (anchor.x + anchor.width),
            );
          })
          .toBeLessThanOrEqual(1);
      });
    }
  });
}

test("the pivot drawer stays pinned to the inline end", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const figure = await example(
    page,
    "/docs/grid/pretable-surface",
    "local-pivot",
  );
  await figure.getByRole("button", { name: "Pivot", exact: true }).click();
  await figure.getByRole("tab", { name: /Pivot settings/ }).click();
  await expect(
    page.locator('dialog[data-pretable-pivot="drawer"]'),
  ).toBeVisible();
  expect(await rect(page)).toEqual({ left: 70, top: 0, right: 0, bottom: 0 });
});
