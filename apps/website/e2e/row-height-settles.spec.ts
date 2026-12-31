import { expect, test, type Page } from "@playwright/test";
import { waitForGridReady } from "./helpers";

/**
 * A cell child that fills its cell reports the row's applied height back into
 * the next measurement. If its text also paints past its box, every pass grows
 * the row and the page locks. A locked page answers nothing, so without the
 * fix these fail by timing out, not on an assertion.
 */
const rowHeight = (page: Page, id: string) =>
  page
    .locator(`[data-pretable-row-id="${id}"]`)
    .evaluate((row) => row.getBoundingClientRect().height);

/** The height over thirty frames: one value when it has settled. */
const heightsOverFrames = (page: Page, id: string) =>
  page.locator(`[data-pretable-row-id="${id}"]`).evaluate(async (row) => {
    const seen = new Set<number>();
    for (let frame = 0; frame < 30; frame += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      seen.add(row.getBoundingClientRect().height);
    }
    return [...seen];
  });

/** How far the error's glyphs reach past its line box. */
const errorOverflow = (page: Page) =>
  page.locator("[data-pretable-edit-error]").evaluate((error) => {
    const text = document.createRange();
    text.selectNodeContents(error);
    return (
      text.getBoundingClientRect().bottom - error.getBoundingClientRect().bottom
    );
  });

async function showError(page: Page) {
  const field = page.locator(".pretable-cell-editor");
  await page
    .locator('[data-pretable-row-id="a"] [data-pretable-column-id="quantity"]')
    .click();
  await page.keyboard.press("F2");
  await expect(field).toBeFocused();
  await field.fill("-1");
  await field.press("Enter");
  await expect(field).toHaveAttribute("aria-invalid", "true");
}

// "normal" is what grid.css ships, in the site's own font; the other is
// fractional and shorter than any font's glyphs, so it overflows everywhere.
for (const lineHeight of ["normal", "12.3px"]) {
  test(`a row showing an edit error settles with line-height ${lineHeight}`, async ({
    page,
  }) => {
    await page.goto("/fixtures/editor-kit");
    await waitForGridReady(page);
    await page.addStyleTag({
      content: `[data-pretable-edit-error] { line-height: ${lineHeight} }`,
    });
    const before = await rowHeight(page, "a");
    await showError(page);
    if (lineHeight !== "normal")
      expect(await errorOverflow(page)).toBeGreaterThan(0);
    // The field gives up the room, so the row does not move at all.
    expect(await heightsOverFrames(page, "a")).toEqual([before]);
  });
}

test("a compact row grows once to fit the field and its error", async ({
  page,
}) => {
  await page.goto("/fixtures/editor-kit");
  await waitForGridReady(page);
  await page.addStyleTag({
    content:
      ":root { --pretable-row-height: 24px !important } [data-pretable-edit-error] { line-height: 12.3px }",
  });
  await page.getByRole("button", { name: "Toggle compact" }).click();
  await waitForGridReady(page);
  await showError(page);
  const heights = await heightsOverFrames(page, "a");
  expect(heights).toHaveLength(1);
  expect(heights[0]).toBeLessThan(80);
});

test("cells that fill their row, and fractional wrapped lines, settle", async ({
  page,
}) => {
  await page.goto("/fixtures/row-height-settle");
  await waitForGridReady(page);
  for (const id of ["filled", "wrapped"]) {
    for (const column of ["pinned", "filled"]) {
      const overflow = await page
        .locator(
          `[data-pretable-row-id="${id}"] [data-pretable-column-id="${column}"] [data-filled]`,
        )
        .evaluate((box) => {
          const text = document.createRange();
          text.selectNodeContents(box);
          return (
            text.getBoundingClientRect().bottom -
            box.getBoundingClientRect().bottom
          );
        });
      expect(overflow).toBeGreaterThan(0);
    }
    expect(await heightsOverFrames(page, id)).toHaveLength(1);
  }
  const single = await rowHeight(page, "filled");
  const wrapped = await rowHeight(page, "wrapped");
  expect(wrapped).toBeGreaterThan(single);
  expect(wrapped).toBeLessThan(200);
});

test("a row with a filled cell comes back down when its text gets shorter", async ({
  page,
}) => {
  await page.goto("/fixtures/row-height-settle");
  await waitForGridReady(page);
  const toggle = page.getByRole("button", { name: "Toggle long notes" });
  const before = await rowHeight(page, "wrapped");
  await toggle.click();
  await expect
    .poll(() => rowHeight(page, "wrapped"))
    .toBeGreaterThan(before * 2);
  await toggle.click();
  await expect.poll(() => rowHeight(page, "wrapped")).toBe(before);
  expect(await heightsOverFrames(page, "wrapped")).toEqual([before]);
});

/**
 * The end of a transition asks for a measurement (late-layout.ts), so a
 * measurement that started one would ask for the next, for as long as the page
 * is open. Contents sized from their cell in container units would do that:
 * the trial layout changes their computed height.
 */
test("measuring a row starts no transition in what fills its cell", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    const counted = window as unknown as { started: number };
    counted.started = 0;
    document.addEventListener("transitionrun", (event) => {
      if ((event.target as Element).closest("[data-pretable-row]"))
        counted.started += 1;
    });
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = `
        [data-pretable-cell] { container-type: size }
        [data-filled] { height: 100cqh !important; transition: height 50ms }`;
      document.head.append(style);
    });
  });
  await page.goto("/fixtures/row-height-settle");
  await waitForGridReady(page);
  const started = () =>
    page.evaluate(() => {
      const counted = window as unknown as { started: number };
      const seen = counted.started;
      counted.started = 0;
      return seen;
    });
  // A fresh measurement, asked for the way a finished transition asks.
  await page.waitForTimeout(500);
  await started();
  await page
    .locator('[data-pretable-row-id="filled"] [data-filled]')
    .first()
    .evaluate((box) =>
      box.dispatchEvent(
        new TransitionEvent("transitionend", {
          bubbles: true,
          propertyName: "height",
        }),
      ),
    );
  await page.waitForTimeout(500);
  expect(await started()).toBe(0);
  expect(await heightsOverFrames(page, "filled")).toHaveLength(1);
});
