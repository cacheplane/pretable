import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

async function openOrders(page: Page) {
  await page.goto("/docs/grid/selection", { waitUntil: "domcontentloaded" });
  const example = page.locator("figure").filter({
    has: page.locator('a[href="/examples/group-selection.md"]'),
  });
  await example.scrollIntoViewIfNeeded();
  await expect(
    example.locator("[data-pretable-hydrated]").first(),
  ).toHaveAttribute("data-pretable-hydrated", "true", { timeout: 20_000 });
  return example;
}

test("Shift+Space checks West without opening it and widening the filter preserves exceptions", async ({
  page,
}) => {
  const example = await openOrders(page);
  const west = example
    .locator("[data-pretable-group-cell]")
    .filter({ hasText: "West" });
  await west.click();
  await page.keyboard.press("Shift+Space");
  await expect(west).toBeFocused();
  await expect(west).toContainText("12 of 12");
  await expect(
    example.getByRole("button", { name: "Expand West" }),
  ).toBeVisible();
  await page.keyboard.press("Space");
  await example.getByRole("button", { name: "Expand Seattle" }).click();
  await example.getByRole("checkbox", { name: "Uncheck row 0003" }).click();
  await expect(west).toContainText("11 of 12");
  await example.getByRole("button", { name: "All statuses" }).click();
  await expect(west).toContainText("11 of 16");
  expect(await page.getByText("11 of 16").count()).toBe(1);
  await expect(
    example.getByRole("checkbox", { name: "Check row 0005" }),
  ).not.toBeChecked();
});

test("reveal a hidden order and request Selected CSV again to download only that order", async ({
  page,
}) => {
  const example = await openOrders(page);
  const button = (name: string) => example.getByRole("button", { name });
  const downloads: string[] = [];
  page.on("download", (file) => downloads.push(file.suggestedFilename()));
  await example.getByRole("checkbox", { name: "Check row 0017" }).click();
  await button("Collapse Boston").click();
  await button("Selected CSV").click();
  await expect(example.locator("[data-pretable-checks-detail]")).toContainText(
    "1 in closed groups",
  );
  await button("Fulfilled").click();
  await expect(example.getByText("0 of 4")).toBeVisible();
  await button("Selected CSV").click();
  await expect(example.locator("[data-pretable-checks-detail]")).toContainText(
    "1 filtered out",
  );
  await button("All statuses").click();
  await expect(example.getByText("0 of 16")).toBeVisible();
  await button("Expand Boston").click();
  await expect(
    example.getByRole("checkbox", { name: "Uncheck row 0017" }),
  ).toBeChecked();
  expect(downloads).toHaveLength(0);

  await page.setViewportSize({ width: 320, height: 760 });
  await expect(
    example.locator(
      "[data-pretable-header-cell][data-pretable-column-id=amount]",
    ),
  ).toHaveCount(0);
  const pending = page.waitForEvent("download");
  await button("Selected CSV").click();
  const file = await pending;
  const csv = await readFile(await file.path(), "utf8");
  expect(csv).toContain("Order,Status,Amount");
  expect(csv).toContain("0017 Alder,Pending,$240");
  expect(Array.from(csv.matchAll(/^(\d{4}) /gm), (match) => match[1])).toEqual([
    "0017",
  ]);
  expect(file.suggestedFilename()).toContain("-PARTIAL");
  expect(downloads).toHaveLength(1);
  await expect(
    example.locator("[data-pretable-checks] [aria-live=polite]"),
  ).toContainText("3 columns exported, partial file");
});

for (const width of [320, 390])
  test(`${width}px layout keeps the Seattle order and count in view`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 760 });
    const example = await openOrders(page);
    await example.getByRole("button", { name: "Expand West" }).click();
    await example.getByRole("button", { name: "Expand Seattle" }).click();
    await example.getByRole("checkbox", { name: "Check row 0003" }).click();
    await expect(
      example.locator(
        "[data-pretable-header-cell][data-pretable-column-id=status], [data-pretable-header-cell][data-pretable-column-id=amount]",
      ),
    ).toHaveCount(0);
    await expect(example.getByText("1 of 4")).toBeInViewport({ ratio: 1 });
    const label = example
      .locator("[data-pretable-leaf-preview]")
      .filter({ hasText: "0003 Meridian" });
    await expect(label).toBeInViewport({ ratio: 1 });
    await expect(
      example.locator(
        '[data-pretable-row-id="0003"] [data-pretable-column-id="order"]',
      ),
    ).not.toBeInViewport();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });

test("wrapping the closed-group count keeps the compact grid height stable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 760 });
  const example = await openOrders(page);
  const viewport = example.getByRole("treegrid");
  const status = example.locator("[data-pretable-checks-status]");
  await expect(status).toContainText("0 checked");
  // Let the footer's ResizeObserver update the body before each measurement.
  const height = () =>
    viewport.evaluate(async (node) => {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      return node.clientHeight;
    });
  const initial = await height();
  await example
    .getByRole("checkbox", { name: "Check matching rows in West" })
    .click();
  await expect(status).toContainText("12 in closed groups");
  expect(await height()).toBe(initial);
});
