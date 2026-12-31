import { expect, test, type Page } from "@playwright/test";

import {
  expectClipboardText,
  pasteIntoCell,
  waitForGridReady,
} from "./helpers";

/**
 * Copy and paste through the shortcuts and the real clipboard.
 *
 * Browsers disagree about where a clipboard event goes when a grid cell has
 * focus, so only a real one can show that it reaches the grid.
 */
const SCOPE = '[data-example-id="paste-geometry"]';

async function open(page: Page) {
  await page.goto("/docs/grid/paste", { waitUntil: "domcontentloaded" });
  await page.locator(SCOPE).scrollIntoViewIfNeeded();
  await waitForGridReady(page, SCOPE);
  const column = (id: string) =>
    page.locator(
      `${SCOPE} [data-pretable-cell][data-pretable-column-id="${id}"]`,
    );
  return { symbols: column("symbol"), quantities: column("qty") };
}

test("paste fills cells from the focused one @firefox", async ({ page }) => {
  const { symbols, quantities } = await open(page);
  await pasteIntoCell(page, symbols.nth(1), "ZZA\t901\nZZB\t902");
  await expect(page.locator(SCOPE).getByTestId("paste-status")).toHaveText(
    "Pasted 4 of 4 cells.",
  );
  await expect(symbols.nth(1)).toHaveText("ZZA");
  await expect(quantities.nth(1)).toHaveText("901");
  await expect(symbols.nth(2)).toHaveText("ZZB");
  await expect(quantities.nth(2)).toHaveText("902");
  await expect(symbols.nth(3)).toHaveText("GOOGL");
});

test("copy puts the selected cells on the clipboard, ready to paste back @firefox", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(
    browserName === "webkit",
    "WebKit gives a test no way to grant or read the clipboard",
  );
  if (browserName === "chromium")
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const { symbols, quantities } = await open(page);
  await symbols.nth(0).click();
  await quantities.nth(1).click({ modifiers: ["Shift"] });
  await page.keyboard.press("ControlOrMeta+c");
  await expectClipboardText(page, "NVDA\t500\nMSFT\t200");

  await symbols.nth(2).click();
  await page.keyboard.press("ControlOrMeta+v");
  await expect(symbols.nth(2)).toHaveText("NVDA");
  await expect(quantities.nth(3)).toHaveText("200");
});
