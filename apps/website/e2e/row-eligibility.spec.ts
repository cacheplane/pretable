import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

async function openOrders(page: Page) {
  await page.goto("/docs/grid/selection", { waitUntil: "domcontentloaded" });
  const example = page.locator("figure").filter({
    has: page.locator('a[href="/examples/row-eligibility.md"]'),
  });
  await example.scrollIntoViewIfNeeded();
  await expect(example.locator("[data-pretable-checks-status]")).toContainText(
    "10 checked",
    { timeout: 20_000 },
  );
  const grid = example.getByRole("treegrid");
  await expect
    .poll(() => grid.evaluate((node) => node.scrollHeight - node.clientHeight))
    .toBeLessThanOrEqual(1);
  await expect(
    example.getByRole("table", { name: "Matching orders" }),
  ).toContainText("$7,330");
  return example;
}

test("Shift+Space respects a hold and checks a closed region without disclosure", async ({
  page,
}) => {
  const example = await openOrders(page);
  const cascade = example.locator(
    '[data-pretable-row-id="0002"] [data-pretable-group-leaf]',
  );
  await cascade.getByText("Cascade").click();
  await expect(cascade).toBeFocused();
  await expect(cascade).toHaveAccessibleDescription("On hold");
  await page.keyboard.press("Shift+Space");
  await expect(cascade).toBeFocused();
  await expect(
    example.locator("[data-pretable-checks] [aria-live]"),
  ).toHaveText("On hold");
  await example.getByRole("button", { name: "Clear checks" }).click();
  const west = example
    .locator("[data-pretable-group-cell]")
    .filter({ hasText: "West" });
  await west.getByText("West").click();
  await page.keyboard.press("Space");
  await expect(
    example.getByRole("button", { name: "Expand West" }),
  ).toBeVisible();
  await page.keyboard.press("Shift+Space");
  await expect(west).toBeFocused();
  await expect(west).toContainText("10 of 10 eligible");
  await expect(example.locator("[data-pretable-checks-status]")).toContainText(
    "10 in closed groups",
  );
  await page.keyboard.press("Enter");
  await expect(cascade).toBeVisible();
  await example
    .getByRole("button", { name: "Put on hold for 0003 Meridian" })
    .click();
  await expect(west).toContainText("9 of 9 eligible");
  await example
    .getByRole("button", { name: "Release hold for 0003 Meridian" })
    .click();
  await expect(west).toContainText("9 of 10 eligible");
  await expect(
    example.getByRole("checkbox", { name: "Check all eligible" }),
  ).toHaveAttribute("aria-checked", "mixed");
});

test("Selected CSV waits for disclosure and omits both held orders", async ({
  page,
}) => {
  const example = await openOrders(page);
  const csv = example.getByRole("button", { name: "Selected CSV" });
  const downloads: string[] = [];
  page.on("download", (file) => downloads.push(file.suggestedFilename()));
  await csv.click();
  await expect(example.locator("[data-pretable-checks-detail]")).toContainText(
    "7 in closed groups",
  );
  await example.getByRole("button", { name: "Expand Portland" }).click();
  await example.getByRole("button", { name: "Expand Oakland" }).click();
  await expect(example.locator("[data-pretable-checks-status]")).toHaveText(
    "10 checked",
  );
  expect(downloads).toHaveLength(0);
  const pending = page.waitForEvent("download");
  await csv.click();
  const text = await readFile(await (await pending).path(), "utf8");
  expect(Array.from(text.matchAll(/^(\d{4}) /gm), (match) => match[1])).toEqual(
    [
      "0001",
      "0003",
      "0004",
      "0007",
      "0009",
      "0010",
      "0012",
      "0013",
      "0014",
      "0015",
    ],
  );
});

for (const width of [320, 390]) {
  test(`${width}px keeps held orders, reasons and group counts readable`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    const example = await openOrders(page);
    const row = example.locator('[data-pretable-row-id="0002"]');
    await row.scrollIntoViewIfNeeded();
    await expect(row.getByText("Cascade")).toBeInViewport({ ratio: 1 });
    await expect(row.locator("[data-pretable-check-reason]")).toBeInViewport({
      ratio: 1,
    });
    await expect(row.getByRole("checkbox")).toBeDisabled();
    await expect(row.getByText("$860")).toBeInViewport({ ratio: 1 });
    const count = example
      .locator("[data-pretable-checked-count]")
      .filter({ hasText: "10 of 10 eligible" });
    await count.scrollIntoViewIfNeeded();
    await expect(count).toBeInViewport({ ratio: 1 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}
