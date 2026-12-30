import { expect, type Page, test } from "@playwright/test";

import {
  scrollViewportTo,
  waitForGridReady,
  waitForHomeReady,
} from "./helpers";

/**
 * grid.css puts a header's filter and menu buttons where a right-aligned label
 * sits. home.css moves them to the label's empty side with a measured label
 * width per column, so a renamed header, a new font or a new number column puts
 * them back on top of the text without anything else noticing.
 */
const RIGHT_ALIGNED = [
  {
    scope: '[data-testid="hero-bezel"]',
    columns: ["qty", "last", "mktValue", "dayPnl", "weight"],
  },
  { scope: "#rejected-writes", columns: ["qty", "price", "value"] },
  { scope: "#scale", columns: ["c1", "c2"] },
  {
    scope: "#column-layout",
    columns: ["qty", "last", "mktValue", "dayPnl", "weight"],
  },
];

/** Where each drawn right-aligned label and its buttons are, in px. */
const headerBoxes = (page: Page, scope: string) =>
  page.locator(`${scope} [data-pretable-header-cell]`).evaluateAll((cells) =>
    cells
      .filter(
        (cell) => cell.getAttribute("data-pretable-column-align") === "end",
      )
      .map((cell) => {
        const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        range.selectNodeContents(walker.nextNode()!);
        const label = range.getBoundingClientRect();
        const overlays = cell.nextElementSibling;
        return {
          id: cell.getAttribute("data-pretable-column-id")!,
          cellLeft: cell.getBoundingClientRect().left,
          label: { left: label.left, right: label.right },
          buttons: [
            ...(overlays?.querySelectorAll(
              "[data-pretable-filter-funnel], [data-pretable-column-menu-button]",
            ) ?? []),
          ].map((button) => {
            const { left, right } = button.getBoundingClientRect();
            return { left, right };
          }),
        };
      }),
  );

test("no header button covers a right-aligned label", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForHomeReady(page);
  for (const { scope, columns } of RIGHT_ALIGNED) {
    await page.locator(scope).scrollIntoViewIfNeeded();
    await waitForGridReady(page, scope);
    const viewport = page.locator(`${scope} [data-pretable-scroll-viewport]`);
    const seen = new Set<string>();
    // Header cells are virtualized sideways, so look from more than one place.
    for (const at of ["start", "middle", "end"] as const) {
      if (scope === "#scale" && at !== "start") break;
      await scrollViewportTo(viewport, at);
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(done)),
      );
      for (const { id, cellLeft, label, buttons } of await headerBoxes(
        page,
        scope,
      )) {
        const where = `${scope} ${id}`;
        expect(buttons.length, `${where} has buttons`).toBeGreaterThan(0);
        for (const button of buttons) {
          const overlap =
            Math.min(button.right, label.right) -
            Math.max(button.left, label.left);
          expect(overlap, `${where}: button over its label`).toBeLessThan(0.5);
          expect(button.left, `${where}: button in its cell`).toBeGreaterThan(
            cellLeft - 0.5,
          );
        }
        seen.add(id);
      }
    }
    for (const column of columns) expect(seen, scope).toContain(column);
  }
});

// 1199 and 1200 are either side of where the whole book starts to fit.
for (const width of [320, 390, 768, 1023, 1024, 1199, 1200]) {
  test(`the hero shows the agent's note without scrolling at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForGridReady(page);
    const viewport = page.locator("[data-pretable-scroll-viewport]").first();
    expect(
      await viewport.evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
    const note = viewport.locator(
      '[data-pretable-row-id="AVGO"] [data-pretable-column-id="analyst"]',
    );
    await expect(note).toContainText("no case for adding", { timeout: 12_000 });
    const [noteBox, gridBox] = [
      (await note.boundingBox())!,
      (await viewport.boundingBox())!,
    ];
    expect(noteBox.x + noteBox.width).toBeLessThanOrEqual(
      gridBox.x + gridBox.width + 1,
    );
    expect(noteBox.y).toBeLessThan(gridBox.y + gridBox.height);
  });
}

test("each tier is visibly busier than the one before, and pause stops it", async ({
  page,
}) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForHomeReady(page);
  await waitForGridReady(page);
  /** Price cells that changed on screen over two seconds. */
  const changes = () =>
    page.evaluate(async () => {
      const read = () =>
        new Map(
          [
            ...document.querySelectorAll(
              '[data-testid="hero-bezel"] [data-pretable-row]',
            ),
          ].map((row) => [
            row.getAttribute("data-pretable-row-id"),
            row.querySelector('[data-pretable-column-id="last"]')?.textContent,
          ]),
        );
      let count = 0;
      let before = read();
      const until = performance.now() + 2_000;
      while (performance.now() < until) {
        await new Promise((done) => requestAnimationFrame(done));
        const now = read();
        for (const [id, price] of now) {
          if (before.has(id) && before.get(id) !== price) count += 1;
        }
        before = now;
      }
      return count;
    });
  const counts: number[] = [];
  for (const tier of ["Calm", "Active", "Volatile"]) {
    await page.getByRole("radio", { name: tier }).click();
    counts.push(await changes());
  }
  const [calm, active, volatile] = counts as [number, number, number];
  expect(active, String(counts)).toBeGreaterThan(calm);
  expect(volatile, String(counts)).toBeGreaterThan(active * 1.5);
  await page.getByRole("button", { name: "Pause market" }).click();
  expect(await changes()).toBe(0);
});

for (const width of [320, 390]) {
  test(`the portfolio figures are never cut off at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForGridReady(page);
    const summary = page.getByRole("complementary", {
      name: "Portfolio summary",
    });
    const spare = () =>
      summary.evaluate((el) => {
        const text = el.querySelector('[data-testid="summary-pnl"]')!;
        return (
          el.getBoundingClientRect().bottom -
          text.lastElementChild!.getBoundingClientRect().bottom
        );
      });
    expect(await spare()).toBeGreaterThanOrEqual(0);
    // The spacing of WCAG 1.4.12.
    await page.addStyleTag({
      content:
        "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }",
    });
    expect(await spare()).toBeGreaterThanOrEqual(0);
  });
}
