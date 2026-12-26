import { expect, test, type Page } from "@playwright/test";

import { columnParts } from "./helpers";

async function openOrders(page: Page) {
  await page.goto("/docs/grid/selection", { waitUntil: "domcontentloaded" });
  const example = page.locator('[data-example-id="selection-statistics"]');
  await expect(example).toBeAttached();
  await example.scrollIntoViewIfNeeded();
  const grid = example.getByRole("grid", { name: "West orders" });
  const stats = example.getByRole("region", { name: "Selection statistics" });
  const total = example.getByRole("table", { name: "Matching rows" });
  const picker = example.getByRole("combobox", { name: "Example" });
  await expect(grid).toHaveAttribute("data-pretable-hydrated", "true", {
    timeout: 20_000,
  });
  await expect(stats.locator("dd")).toHaveText(["$160", "$40", "$20", "$100"]);
  const amount = (id: string) => columnParts(grid, "amount", id).cell;
  return { grid, stats, total, picker, amount };
}

test("the five selected amounts distinguish a blank from zero", async ({
  page,
}) => {
  const { stats, total, picker } = await openOrders(page);
  await expect(stats).toContainText("5 cells");
  await expect(stats).toContainText("4 numbers");
  await expect(stats.locator("dt")).toHaveText([
    "Sum",
    "Average",
    "Min",
    "Max",
  ]);
  await expect(total).toContainText("$160");
  await picker.selectOption({ label: "Zero instead of blank" });
  await expect(stats).toContainText("5 numbers");
  await expect(stats.locator("dd")).toHaveText(["$160", "$32", "$0", "$100"]);
  await expect(total).toContainText("$160");
});

test("overlap counts each cell once and mixed columns withhold arithmetic", async ({
  page,
}) => {
  const { stats, picker, grid } = await openOrders(page);
  await picker.selectOption({ label: "Overlapping ranges" });
  await expect(stats).toContainText("4 cells");
  await expect(stats.locator("dd")).toHaveText(["$160", "$40", "$20", "$100"]);

  await picker.selectOption({ label: "Mixed columns" });
  await expect(stats).toContainText("Multiple columns");
  await expect(stats).toContainText("10 cells");
  await expect(stats).toContainText("4 numbers");
  await expect(stats.locator("dd")).toHaveCount(0);
  await expect(grid.locator('[data-pretable-selected="true"]')).toHaveCount(10);

  await picker.selectOption({ label: "Text IDs" });
  await expect(stats).toContainText("No numbers");
  await expect(stats).toContainText("0 numbers");

  await picker.selectOption({ label: "Restricted access" });
  await expect(stats).toContainText("Statistics unavailable");
  await expect(stats).not.toContainText(/cells|numbers|\$/);
  await picker.selectOption({ label: "No selection" });
  await expect(stats).toContainText("Select cells to see statistics");
});

test("Shift+Arrow extends the selection without moving focus to the subtotal", async ({
  page,
}) => {
  const { amount, stats, total } = await openOrders(page);
  await amount("0002").click();
  await expect(stats).toContainText("1 cell");
  await expect(stats.locator("dd")).toHaveCount(0);
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowDown");
  await expect(stats.locator("dd")).toHaveText(["$60", "$20", "$20", "$20"]);
  await expect(stats.getByRole("status")).toContainText("Sum $60");
  await expect(amount("0004")).toBeFocused();
  await expect(total).toContainText("$160");
  await page.keyboard.press("Escape");
  await expect(stats).toContainText("Select cells to see statistics");
  await expect(stats.getByRole("status")).toBeEmpty();
});

test("reverse dragging and additive clicks update the selection independently of the report", async ({
  page,
}) => {
  const { grid, amount, stats, total } = await openOrders(page);
  await grid.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const from = (await amount("0004").boundingBox())!;
  const to = (await amount("0002").boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
    steps: 12,
  });
  await expect(stats.locator("dd").first()).toHaveText("$60");
  await page.mouse.up();
  await expect(stats.getByRole("status")).toContainText("3 cells");
  await amount("0001").click();
  await amount("0004").click({ modifiers: ["ControlOrMeta"] });
  await expect(stats).toContainText("2 cells");
  await expect(stats.locator("dd")).toHaveText(["$120", "$60", "$20", "$100"]);
  await expect(total).toContainText("$160");
});

test("a narrower table keeps Amount visible and reserves the same space across selections", async ({
  page,
}) => {
  const { amount, grid, picker, stats } = await openOrders(page);
  const initialHeight = (await stats.boundingBox())!.height;
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(grid).toHaveAttribute("aria-colcount", "3");
  await expect
    .poll(async () => (await stats.boundingBox())!.height)
    .toBeGreaterThan(initialHeight);
  const narrowHeight = (await stats.boundingBox())!.height;
  const cell = (await amount("0005").boundingBox())!;
  const frame = (await grid.boundingBox())!;
  const select = (await picker.boundingBox())!;
  expect(
    Math.abs(select.x + select.width - frame.x - frame.width),
  ).toBeLessThanOrEqual(2);
  expect(cell.x + cell.width).toBeLessThanOrEqual(frame.x + frame.width + 1);
  expect(cell.y + cell.height).toBeLessThanOrEqual(frame.y + frame.height + 1);
  await expect(stats.locator("dd")).toHaveText(["$160", "$40", "$20", "$100"]);
  await picker.selectOption({ label: "No selection" });
  await expect(stats).toContainText("Select cells to see statistics");
  expect((await stats.boundingBox())!.height).toBe(narrowHeight);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
