import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { waitForGridReady } from "./helpers";

/**
 * Layout that moves after the grid has measured, without the grid rendering
 * anything: a column still on its way to its new width, and a web font that
 * arrives late. Either way the row must end at the height its text needs.
 */
const FIXTURE = "/fixtures/row-height-late";

/** Styles that are there before the grid first renders. */
const styleFromStart = (page: Page, css: string) =>
  page.addInitScript((text) => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = text;
      document.head.append(style);
    });
  }, css);

/** Drawn height of the first row, and what its text needs right now. */
const measure = (page: Page) =>
  page.locator('[data-pretable-row-id="a"]').evaluate((row) => {
    const cell = row.querySelector<HTMLElement>("[data-pretable-wrap='true']")!;
    const style = getComputedStyle(cell);
    const text = document.createRange();
    text.selectNodeContents(cell);
    const content = [
      style.paddingTop,
      style.paddingBottom,
      style.borderTopWidth,
      style.borderBottomWidth,
    ].reduce(
      (sum, value) => sum + parseFloat(value),
      text.getBoundingClientRect().height,
    );
    const floor = parseFloat(
      getComputedStyle(row).getPropertyValue("--pretable-row-height"),
    );
    return {
      row: row.getBoundingClientRect().height,
      needed: Math.max(floor, Math.ceil(content)),
      width: cell.getBoundingClientRect().width,
    };
  });

/** Settled: the row is what its text needs, and stays so. */
async function expectFit(page: Page) {
  await expect
    .poll(async () => {
      const { row, needed } = await measure(page);
      return row - needed;
    })
    .toBe(0);
}

const REDUCED_MOTION_RESET = `
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.01ms !important;
    }
  }`;

for (const [name, css] of [
  ["the usual reduced-motion reset", REDUCED_MOTION_RESET],
  [
    "a slow width transition",
    "[data-pretable-cell] { transition: width 0.3s }",
  ],
] as const) {
  test(`wrapped rows fit their text after a resize under ${name}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 340, height: 720 });
    await styleFromStart(page, css);
    await page.goto(FIXTURE);
    await waitForGridReady(page);
    await expectFit(page);
    const narrow = await measure(page);
    await page.setViewportSize({ width: 1200, height: 720 });
    await expect
      .poll(async () => (await measure(page)).width)
      .toBeGreaterThan(800);
    await expectFit(page);
    const wide = await measure(page);
    expect(wide.row).toBeLessThan(narrow.row);
    await page.setViewportSize({ width: 340, height: 720 });
    await expect
      .poll(async () => (await measure(page)).width)
      .toBe(narrow.width);
    await expectFit(page);
    expect((await measure(page)).row).toBe(narrow.row);
  });
}

test("wrapped rows fit their text after a web font arrives late", async ({
  page,
}) => {
  const font = readFileSync(
    new URL(
      "../node_modules/@fontsource-variable/hanken-grotesk/files/hanken-grotesk-latin-wght-normal.woff2",
      import.meta.url,
    ),
  );
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/late-font.woff2", async (route) => {
    await released;
    await route.fulfill({ body: font, contentType: "font/woff2" });
  });
  // Twice the size, so the swap changes the line count and not a rounding.
  await styleFromStart(
    page,
    `@font-face {
      font-family: Late;
      src: url(/late-font.woff2) format("woff2");
      size-adjust: 200%;
      font-display: swap;
    }
    [data-pretable-cell] { font-family: Late, monospace !important }`,
  );
  await page.setViewportSize({ width: 600, height: 720 });
  await page.goto(FIXTURE, { waitUntil: "domcontentloaded" });
  await waitForGridReady(page);
  await expectFit(page);
  const before = await measure(page);
  release();
  await expect
    .poll(async () => (await measure(page)).needed)
    .toBeGreaterThan(before.needed);
  await expectFit(page);
});
