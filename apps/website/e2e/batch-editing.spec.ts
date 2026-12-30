import { expect, test, type Page } from "@playwright/test";
import { columnParts, waitForGridReady } from "./helpers";

async function openBatch(page: Page) {
  await page.goto("/docs/grid/editing#batch-editing", {
    waitUntil: "domcontentloaded",
  });
  const scope = '[data-example-id="batch-editing"]';
  const example = page.locator(scope);
  await example.scrollIntoViewIfNeeded();
  await waitForGridReady(page, scope);
  const grid = example.getByRole("grid", { name: "Orders" });
  const button = (name: string) =>
    example.getByRole("button", { name, exact: true });
  const filter = example.getByRole("combobox", { name: "Order filter" });
  const cell = (id: string, column: string) =>
    columnParts(grid, column, id).cell;
  async function stage(id: string, column: string, value: string) {
    await cell(id, column).dblclick();
    const input = grid.getByRole(column === "amount" ? "textbox" : "combobox");
    await input.fill(value);
    await input.press("Enter");
    await expect(input).toHaveCount(0);
  }
  async function report(count: number, matching: string, all: string) {
    await expect(columnParts(grid, "id").cell).toHaveCount(count);
    await expect(
      example.locator('[data-pretable-summary-column="amount"]'),
    ).toHaveText([matching, all]);
  }

  await report(5, "$160", "$160");
  await button("Batch edit").press("Space");
  return { example, grid, button, cell, stage, filter, report };
}

test("review keeps saved totals until one save, undo and redo", async ({
  page,
}) => {
  const { example, button, stage, filter, report, cell } =
    await openBatch(page);
  await stage("0002", "status", "Ready");
  await stage("0003", "amount", "55");
  await stage("0005", "priority", "High");
  await button("Review 3 changes").click();
  const review = example.getByRole("complementary", { name: "Review changes" });
  const heading = review.getByRole("heading", { name: "Changes (3)" });
  await expect(heading).toBeFocused();
  // The MDX article's heading and list spacing must stay outside the grid.
  await expect(heading).toHaveCSS("margin-top", "0px");
  await expect(review.getByRole("list")).toHaveCSS("padding-left", "0px");
  await expect(review.getByRole("listitem").first()).toHaveCSS(
    "margin-top",
    "0px",
  );
  await expect(review.getByRole("listitem")).toHaveText([
    /0002.*Status.*Pending.*Ready/,
    /0003.*Amount.*\$20.*\$55/,
    /0005.*Priority.*Normal.*High/,
  ]);
  await report(5, "$160", "$160");
  await button("Save 3 changes").click();
  await report(4, "$175", "$195");
  await expect(cell("0002", "status")).toHaveCount(0);
  await button("Undo 3 changes").click();
  await report(5, "$160", "$160");
  await expect(cell("0002", "status")).toHaveText("Pending");
  await expect(cell("0005", "priority")).toHaveText("Normal");
  await button("Redo 3 changes").click();
  await report(4, "$175", "$195");
  await filter.selectOption({ label: "All orders" });
  await expect(cell("0002", "status")).toHaveText("Ready");
  await expect(cell("0005", "priority")).toHaveText("High");
});

test("a hidden draft needs confirmation in the narrow review", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const { example, button, stage, filter, report, grid } =
    await openBatch(page);
  await stage("0003", "amount", "55");
  await filter.selectOption({ label: "Normal priority" });
  await report(3, "$120", "$160");
  await button("Save 1 change").click();
  const panel = example.getByRole("complementary", { name: "Review changes" });
  await expect(panel).toContainText("Filtered out");
  await report(3, "$120", "$160");
  const box = (await panel.boundingBox())!;
  const table = (await grid.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(table.y + table.height);
  for (const item of [
    panel,
    button("Discard"),
    button("Save 1 hidden change"),
  ]) {
    const bounds = (await item.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
  }
  await button("Save 1 hidden change").click();
  await report(3, "$120", "$195");
});

test("an invalid input stays open and Escape preserves the draft for discard", async ({
  page,
}) => {
  const { grid, button, stage, cell, report, filter } = await openBatch(page);
  const amount = cell("0003", "amount");
  await stage("0003", "amount", "55");
  await amount.dblclick();
  const input = grid.getByRole("textbox");
  await input.fill("-1");
  await input.press("Enter");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  // A fractional error line once caused Firefox to grow this row on every
  // layout pass. Check the invalid editor settles across browser frames.
  const heights = await amount.evaluate(async (cell) => {
    const samples = [];
    for (let i = 0; i < 3; i++) {
      await new Promise(requestAnimationFrame);
      samples.push(cell.getBoundingClientRect().height);
    }
    return samples;
  });
  expect(heights[2]).toBe(heights[1]);
  await expect(input).toBeFocused();
  const update = button("Simulate update to 0003");
  await expect(filter).toBeDisabled();
  await expect(update).toBeDisabled();
  // Exercise the change handler even when the native picker is unavailable.
  await filter.selectOption({ label: "Normal priority" }, { force: true });
  await expect(filter).toHaveValue("status");
  await expect(input).toHaveValue("-1");
  await expect(input).toBeFocused();
  await report(5, "$160", "$160");
  await input.press("Escape");
  await expect(filter).toBeEnabled();
  await expect(update).toBeEnabled();
  await expect(amount).toHaveText("$55");
  await button("Discard").click();
  await expect(button("Keep editing")).toBeFocused();
  await button("Discard changes").click();
  await report(5, "$160", "$160");
  await expect(amount).toHaveText("$20");
  await expect(button("Undo")).toBeDisabled();
});

test("Review again keeps the draft and Undo restores the other writer's amount", async ({
  page,
}) => {
  const { example, button, stage, cell, report } = await openBatch(page);
  await stage("0003", "amount", "55");
  await button("Review 1 change").click();
  await button("Simulate update to 0003").click();
  await expect(example.getByText(/Saved now · \$32/)).toBeVisible();
  await button("Review again").click();
  await expect(button("Use current")).toHaveCount(0);
  await report(5, "$172", "$172");
  await button("Save 1 change").click();
  await report(5, "$195", "$195");
  await button("Undo 1 change").click();
  await expect(cell("0003", "amount")).toHaveText("$32");
});
