import { expect, test, type Page } from "@playwright/test";
import { columnParts, waitForGridReady } from "./helpers";

const allOrders = ["0001", "0002", "0003", "0004", "0005"];
const remaining = ["0001", "0005"];

async function openOrders(page: Page) {
  await page.goto("/docs/grid/editing#apply-to-selection", {
    waitUntil: "domcontentloaded",
  });
  const scope = '[data-example-id="range-editing"]';
  const example = page.locator(scope);
  await example.scrollIntoViewIfNeeded();
  await waitForGridReady(page, scope);
  const grid = example.getByRole("grid", { name: "Orders" });
  const action = example.getByRole("button", { name: "Apply to selection" });
  const dialog = page.getByRole("dialog", { name: "Apply to selection" });
  const field = dialog.getByRole("combobox", { name: "Status" });
  const apply = dialog.getByRole("button", { name: "Apply", exact: true });
  const status = (id: string) => columnParts(grid, "status", id).cell;

  async function report(ids: string[], sum: string) {
    await expect(columnParts(grid, "id").cell).toHaveText(ids);
    await expect(columnParts(grid, "amount", "0005").cell).toHaveText("");
    await expect(
      example.getByText("Status is Pending", { exact: true }),
    ).toBeVisible();
    for (const [name, count, amount] of [
      ["Matching rows", ids.length, sum],
      ["All rows", 5, "$160"],
    ] as const) {
      const table = example.getByRole("table", { name });
      await expect(
        table.locator('[data-pretable-summary-column="id"]'),
      ).toHaveText(String(count));
      await expect(
        table.locator('[data-pretable-summary-column="amount"]'),
      ).toHaveText(amount);
    }
    const selected = grid.getByRole("gridcell", { selected: true });
    await expect(selected).toHaveCount(ids.length === 5 ? 3 : 0);
    if (ids.length === 5) {
      for (const id of ["0002", "0003", "0004"])
        await expect(status(id)).toHaveAttribute("aria-selected", "true");
    }
  }

  await report(allOrders, "$160");
  return { grid, action, field, apply, dialog, status, report };
}

test("Cancel preserves the selection and one Undo restores all three orders", async ({
  page,
}) => {
  const { action, field, apply, dialog, status, report } =
    await openOrders(page);
  await action.press("Space");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("Pending");
  await expect(apply).toBeDisabled();
  await field.selectOption("Ready");
  await field.press("Escape");
  await expect(dialog).toBeHidden();
  await report(allOrders, "$160");

  await action.click();
  await field.selectOption("Ready");
  await apply.click();
  await report(remaining, "$100");
  await expect(status("0005")).toBeFocused();
  await expect(action).toBeDisabled();

  await page.keyboard.press("ControlOrMeta+z");
  await report(allOrders, "$160");
  await expect(status("0002")).toBeFocused();
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await report(remaining, "$100");
  await expect(status("0005")).toBeFocused();
});

test("the narrow grid keeps the review and both totals on screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const { grid, action, field, apply, dialog, report } = await openOrders(page);
  await expect(grid).toHaveAttribute("aria-colcount", "3");
  await action.click();
  await field.selectOption("Ready");
  await expect(dialog).toBeVisible();
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(12);
  expect(box.x + box.width).toBeLessThanOrEqual(308);
  await apply.click();
  await report(remaining, "$100");
  const amount = (await columnParts(grid, "amount").header.boundingBox())!;
  expect(amount.x + amount.width).toBeLessThanOrEqual(320);
  const totals = page.locator(
    '[data-example-id="range-editing"] [data-pretable-summary-column="amount"]',
  );
  await expect(totals).toHaveCount(2);
  for (const total of await totals.all()) {
    const box = (await total.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    expect(await total.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("a locked order blocks all three changes and Reset clears the lock", async ({
  page,
}) => {
  const { action, dialog, field, apply, report } = await openOrders(page);
  const example = page.locator('[data-example-id="range-editing"]');
  const lock = example.getByRole("checkbox", { name: "Lock 0003" });
  await lock.check();
  await action.click();
  await field.selectOption("Ready");
  await apply.click();
  const close = dialog.getByRole("button", { name: "Close" });
  await expect(close).toBeFocused();
  await expect(dialog).toContainText(
    "Order 0003 is locked. No orders changed.",
  );
  await close.press("Enter");
  await report(allOrders, "$160");
  await expect(example.getByRole("button", { name: "Undo" })).toBeDisabled();
  await example.getByRole("button", { name: "Reset" }).click();
  await expect(lock).not.toBeChecked();
  await action.click();
  await field.selectOption("Ready");
  await apply.click();
  await report(remaining, "$100");
});
