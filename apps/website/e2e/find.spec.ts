import { expect, test, type Page } from "@playwright/test";

import { columnParts, waitForGridReady } from "./helpers";

async function openOrders(page: Page) {
  const response = await page.goto("/docs/grid/find", {
    waitUntil: "domcontentloaded",
  });
  expect(response?.status()).toBe(200);
  const scope = '[data-example-id="find"]';
  const example = page.locator(scope);
  await example.scrollIntoViewIfNeeded();
  await waitForGridReady(page, scope);
  const grid = example.getByRole("grid", { name: "Orders" });
  const stats = example.getByRole("region", { name: "Selection statistics" });
  const total = example.getByRole("table", { name: "Matching rows" });
  const amount = (id: string) => columnParts(grid, "amount", id).cell;
  const open = example.getByRole("button", { name: "Find", exact: true });
  const search = example.getByRole("search", { name: "Find in Orders" });
  const input = search.getByRole("textbox", { name: "Find in Orders" });
  const position = search.locator("[data-pretable-find-position]");
  const next = search.getByRole("button", { name: "Next match" });
  const previous = search.getByRole("button", { name: "Previous match" });
  const close = search.getByRole("button", { name: "Close Find" });
  const status = search.getByRole("status");

  async function checkReport() {
    await expect(grid.locator('[data-pretable-selected="true"]')).toHaveCount(
      5,
    );
    await expect(stats).toContainText("5 cells");
    await expect(stats).toContainText("4 numbers");
    await expect(stats.locator("dd")).toHaveText([
      "$160",
      "$40",
      "$20",
      "$100",
    ]);
    await expect(total).toContainText("$160");
  }

  await checkReport();
  await open.click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("");
  return {
    example,
    stats,
    grid,
    amount,
    open,
    search,
    input,
    position,
    next,
    previous,
    close,
    status,
    checkReport,
  };
}

test("Next visits order 0003 and Close returns focus with all five amounts selected", async ({
  page,
}) => {
  const { grid, amount, input, position, next, close, status, checkReport } =
    await openOrders(page);
  await input.fill("$20");
  await expect(position).toHaveText("1 of 3");
  await expect(grid.locator("mark")).toHaveText(["$20", "$20", "$20"]);
  await expect(amount("0002")).toHaveAttribute(
    "data-pretable-find-current",
    "",
  );
  await next.click();
  await expect(next).toBeFocused();
  await expect(position).toHaveText("2 of 3");
  await expect(amount("0003")).toHaveAttribute(
    "data-pretable-find-current",
    "",
  );
  await expect(status).toHaveText("2 of 3, Amount, row 3");
  await checkReport();
  await close.click();
  await expect(amount("0003")).toBeFocused();
  await expect(grid.locator("mark")).toHaveCount(0);
  await checkReport();
});

test("Enter and Shift+Enter wrap in both directions without leaving the field", async ({
  page,
}) => {
  const { amount, input, position, status } = await openOrders(page);
  await input.fill("$20");
  await expect(position).toHaveText("1 of 3");
  await input.press("Shift+Enter");
  await expect(status).toHaveText("Wrapped to end. 3 of 3, Amount, row 4");
  await input.press("Enter");
  await expect(status).toHaveText("Wrapped to start. 1 of 3, Amount, row 2");
  await input.press("Enter");
  await expect(position).toHaveText("2 of 3");
  await expect(input).toBeFocused();
  await input.press("Escape");
  await expect(amount("0003")).toBeFocused();
});

test("a total alone never matches and Clear removes results and speech", async ({
  page,
}) => {
  const { grid, search, input, position, status, previous, next } =
    await openOrders(page);
  await input.fill("$160");
  await expect(position).toHaveText("No matches");
  await expect(status).toHaveText("No matches");
  await expect(next).toBeDisabled();
  await expect(previous).toBeDisabled();
  await input.fill("0005");
  await expect(position).toHaveText("1 of 1");
  await expect(next).toBeDisabled();
  await expect(previous).toBeDisabled();
  await expect(grid.locator("mark")).toHaveText("0005");
  await search.getByRole("button", { name: "Clear search" }).click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("");
  await expect(position).toBeEmpty();
  await expect(status).toBeEmpty();
  await expect(grid.locator("mark")).toHaveCount(0);
});

test("clicking a cell or tabbing out dismisses Find without reclaiming focus", async ({
  page,
}) => {
  const { open, input, position, amount, close, search } =
    await openOrders(page);
  await input.fill("$20");
  await expect(position).toHaveText("1 of 3");
  await amount("0001").click();
  await expect(search).toHaveCount(0);
  await expect(amount("0001")).toBeFocused();
  await open.click();
  await expect(input).toHaveValue("");
  await input.fill("q2");
  await expect(position).toHaveText("1 of 4");
  await close.press("Tab");
  await expect(search).toHaveCount(0);
  await expect(amount("0001")).toBeFocused();
});

test("a narrow host keeps Find, Amount and the report in view", async ({
  page,
}) => {
  const {
    example,
    stats,
    grid,
    amount,
    open,
    input,
    position,
    previous,
    checkReport,
  } = await openOrders(page);
  await input.fill("$20");
  await expect(position).toHaveText("1 of 3");

  // This example removes fields from its authorized schema on small screens.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(grid).toHaveAttribute("aria-colcount", "3");
  await expect(input).toHaveCount(0);
  await expect(grid.locator("mark")).toHaveCount(0);
  await open.press("Space");
  await expect(input).toHaveValue("");
  await input.fill("$20");
  await expect(position).toHaveText("1 of 3");
  await previous.click();
  await expect(position).toHaveText("3 of 3");
  await expect(amount("0004")).toHaveAttribute(
    "data-pretable-find-current",
    "",
  );
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await checkReport();
    const field = (await input.boundingBox())!;
    const actions = (await previous.boundingBox())!;
    expect(actions.y).toBeGreaterThanOrEqual(field.y + field.height);
    const frame = (await grid.boundingBox())!;
    const cell = (await amount("0005").boundingBox())!;
    expect(cell.x + cell.width).toBeLessThanOrEqual(frame.x + frame.width + 1);
    expect(cell.y + cell.height).toBeLessThanOrEqual(
      frame.y + frame.height + 1,
    );
    const pane = (await example.locator("[data-example-pane]").boundingBox())!;
    const strip = (await stats.boundingBox())!;
    expect(strip.y + strip.height).toBeLessThanOrEqual(pane.y + pane.height);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});

test("the Orders title stays clear of Find at intermediate widths", async ({
  page,
}) => {
  const { example, grid, open, search } = await openOrders(page);
  const preview = example.getByRole("tabpanel", { name: "Preview" });
  const host = preview.locator(":scope > div");
  const title = host.getByText("Orders", { exact: true });
  for (const width of [680, 679, 575, 560]) {
    await host.evaluate((node, size) => {
      (node as HTMLElement).style.width = size + "px";
    }, width);
    await expect(grid).toHaveAttribute(
      "aria-colcount",
      width < 575 ? "4" : "5",
    );
    if (await open.isVisible()) await open.click();
    const identity = (await title.locator("..").boundingBox())!;
    const controls = (await search.boundingBox())!;
    expect(identity.x + identity.width).toBeLessThanOrEqual(controls.x);
  }
});
