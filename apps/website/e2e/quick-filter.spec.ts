import { expect, test, type Page } from "@playwright/test";

import { columnParts, openFilterMenu, waitForGridReady } from "./helpers";

const allOrders = ["0001", "0002", "0003", "0004", "0005"];
const twenties = ["0002", "0003", "0004"];

async function openOrders(page: Page) {
  const response = await page.goto("/docs/grid/quick-filter", {
    waitUntil: "domcontentloaded",
  });
  expect(response?.status()).toBe(200);
  const scope = '[data-example-id="quick-filter"]';
  const example = page.locator(scope);
  await example.scrollIntoViewIfNeeded();
  await waitForGridReady(page, scope);
  const grid = example.getByRole("grid", { name: "Orders" });
  const input = example.getByRole("textbox", {
    name: "Quick filter in Orders",
  });
  const clear = example.getByRole("button", { name: "Clear quick filter" });
  const find = example.getByRole("button", { name: "Find", exact: true });
  const search = example.getByRole("textbox", { name: "Find in Orders" });
  const count = example.locator("[data-pretable-quick-filter-count]");
  const matching = example.getByRole("table", { name: "Matching rows" });
  const all = example.getByRole("table", { name: "All rows" });

  async function report(ids: string[], sum: string) {
    await expect(count).toHaveText(`${ids.length} of 5 rows`);
    await expect(columnParts(grid, "id").cell).toHaveText(ids);
    const order = '[data-pretable-summary-column="id"]';
    const amount = '[data-pretable-summary-column="amount"]';
    await expect(matching.locator(order)).toHaveText(
      ids.length ? String(ids.length) : "—",
    );
    await expect(matching.locator(amount)).toHaveText(sum);
    await expect(all.locator(order)).toHaveText("5");
    await expect(all.locator(amount)).toHaveText("$160");
  }

  await report(allOrders, "$160");
  return { example, grid, input, clear, find, search, report };
}

test("Quarter and Quick Filter narrow the same report and clear independently", async ({
  page,
}) => {
  const { example, input, clear, report } = await openOrders(page);
  await input.fill("Q2");
  await report([...twenties, "0005"], "$60");
  await input.fill("Q2 $20");
  await input.press("Enter");
  await report(twenties, "$60");
  await expect(input).toBeFocused();
  const menu = await openFilterMenu(page, "Quarter");
  await menu.getByRole("textbox", { name: "Filter value" }).fill("Q1");
  await report([], "—");
  await page.keyboard.press("Escape");
  await expect(
    example.getByText("No matching rows", { exact: true }),
  ).toBeVisible();
  await clear.click();
  await expect(input).toBeFocused();
  await report(["0001"], "$100");
  const quarter = await openFilterMenu(page, "Quarter");
  await quarter.locator("[data-pretable-filter-clear]").click();
  await report(allOrders, "$160");
});

test("Find highlights cells and visits only the current report", async ({
  page,
}) => {
  const { example, grid, input, find, search, report } = await openOrders(page);
  await find.press("Space");
  await search.fill("$20");
  await expect(grid.locator("mark")).toHaveText(["$20", "$20", "$20"]);
  await report(allOrders, "$160");
  await search.press("Escape");
  await input.fill("Q2 $20");
  await report(twenties, "$60");
  await expect(grid.locator("mark")).toHaveCount(0);
  await find.press("Space");
  await search.fill("Q1");
  const position = example.locator("[data-pretable-find-position]");
  await expect(position).toHaveText("No matches");
  await search.fill("$20");
  await expect(position).toHaveText("1 of 3");
  await search.press("Enter");
  await expect(position).toHaveText("2 of 3");
  await search.press("Escape");
  await expect(columnParts(grid, "amount", "0003").cell).toBeFocused();
  await expect(input).toHaveValue("Q2 $20");
  await report(twenties, "$60");
});

test("a blank amount has no sum and does not match $0", async ({ page }) => {
  const { input, clear, report } = await openOrders(page);
  await input.fill("0005");
  await report(["0005"], "—");
  await input.fill("$0");
  await report([], "—");
  await clear.press("Enter");
  await expect(input).toBeFocused();
  await report(allOrders, "$160");
});

test("resizing keeps the filter, controls and both totals aligned", async ({
  page,
}) => {
  const { example, grid, input, find, report } = await openOrders(page);
  await input.fill("Q2 $20");
  await report(twenties, "$60");
  const title = example.getByText("West · Q1–Q2", { exact: true });
  for (const width of [1280, 680, 575, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    if (width <= 390) await expect(grid).toHaveAttribute("aria-colcount", "3");
    await expect(input).toHaveValue("Q2 $20");
    await report(twenties, "$60");
    const identity = (await title.boundingBox())!;
    const field = (await example
      .locator("[data-pretable-quick-filter-field]")
      .boundingBox())!;
    expect(
      identity.y + identity.height <= field.y ||
        identity.x + identity.width <= field.x,
    ).toBe(true);
    if (width <= 390)
      expect((await find.boundingBox())!.y).toBeGreaterThanOrEqual(
        field.y + field.height,
      );
    for (const id of ["id", "amount"]) {
      const header = (await columnParts(grid, id).header.boundingBox())!;
      const cells = example.locator(`[data-pretable-summary-column="${id}"]`);
      await expect(cells).toHaveCount(2);
      for (const cell of await cells.all()) {
        const box = (await cell.boundingBox())!;
        expect(Math.abs(box.x - header.x)).toBeLessThan(1.5);
        expect(Math.abs(box.width - header.width)).toBeLessThan(1.5);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});

test("English counts and Quarter remain readable in both directions", async ({
  page,
}) => {
  const { example, grid } = await openOrders(page);
  const { header } = columnParts(grid, "quarter");
  const funnel = grid.getByRole("button", { name: "Filter Quarter" });
  const count = example.locator("[data-pretable-quick-filter-count]");
  for (const dir of ["ltr", "rtl"]) {
    await example.evaluate((node, direction) => {
      node.setAttribute("dir", direction);
    }, dir);
    // Text content alone cannot detect an English count drawn as “of 5 rows 5”.
    const inOrder = await count.evaluate((node) => {
      const text = node.firstChild!;
      const range = document.createRange();
      const left = (token: string) => {
        const offset = text.textContent!.indexOf(token);
        range.setStart(text, offset);
        range.setEnd(text, offset + token.length);
        return range.getBoundingClientRect().left;
      };
      return left("5") < left("rows");
    });
    expect(inOrder).toBe(true);
    const text = (await header
      .getByText("Quarter", { exact: true })
      .boundingBox())!;
    expect(text.x + text.width).toBeLessThanOrEqual(
      (await funnel.boundingBox())!.x,
    );
  }
});
