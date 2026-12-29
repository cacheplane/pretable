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

async function openPriorities(page: Page) {
  await page.goto("/docs/grid/editing#fill-down", {
    waitUntil: "domcontentloaded",
  });
  const scope = '[data-example-id="fill-down"]';
  const example = page.locator(scope);
  await example.scrollIntoViewIfNeeded();
  await waitForGridReady(page, scope);
  const grid = example.getByRole("grid", { name: "Order priorities" });
  const button = (name: string) =>
    example.getByRole("button", { name, exact: true });
  const action = button("Fill Down");
  const dialog = page.getByRole("dialog", { name: "Fill Down" });
  const confirm = dialog.getByRole("button", { name: "Fill 2 cells" });
  const priorities = columnParts(grid, "priority").cell;
  await expect(priorities).toHaveText([
    "Normal",
    "High",
    "Normal",
    "High",
    "Low",
  ]);
  return { grid, button, action, dialog, confirm, priorities };
}

test("Fill Down reviews before writing, keeps matches and supports a single Undo", async ({
  page,
}) => {
  const { grid, button, action, dialog, confirm, priorities } =
    await openPriorities(page);
  await action.press("Space");
  const heading = dialog.getByRole("heading", { name: "Fill Down" });
  await expect(heading).toBeFocused();
  await heading.press("Enter");
  await expect(
    dialog.getByRole("region", { name: /Source · Order 0002/ }),
  ).toContainText("High");
  await expect(dialog.getByRole("listitem")).toHaveText([
    /Order 0003.*Normal.*High/,
    /Order 0004.*Already matches/,
    /Order 0005.*Low.*High/,
  ]);
  await heading.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(grid.locator("[data-pretable-range-source]")).toHaveCount(0);
  await action.click();
  await confirm.click();
  await expect(dialog).toBeHidden();
  await expect(priorities).toHaveText([
    "Normal",
    "High",
    "High",
    "High",
    "High",
  ]);
  await button("Undo edit").click();
  await expect(priorities).toHaveText([
    "Normal",
    "High",
    "Normal",
    "High",
    "Low",
  ]);
  await expect(grid.getByRole("gridcell", { selected: true })).toHaveCount(4);
});

test("Fill Down refuses a locked match and reopens a changed source without committing", async ({
  page,
}) => {
  const { button, action, dialog, confirm, priorities } =
    await openPriorities(page);
  const close = dialog.getByRole("button", { name: "Close" });
  await button("Locked match").click();
  await action.click();
  await confirm.click();
  await expect(close).toBeFocused();
  await expect(dialog).toContainText("Order 0004 is locked.");
  await close.click();
  await expect(priorities).toHaveText([
    "Normal",
    "High",
    "Normal",
    "High",
    "Low",
  ]);
  await button("Source changes").click();
  await action.click();
  await confirm.click();
  await expect(close).toBeFocused();
  await dialog.getByRole("button", { name: "Review again" }).click();
  await expect(
    dialog.getByRole("region", { name: /Source · Order 0002/ }),
  ).toContainText("Normal");
  await expect(priorities).toHaveText([
    "Normal",
    "Normal",
    "Normal",
    "High",
    "Low",
  ]);
  await confirm.click();
  await expect(priorities).toHaveText(Array(5).fill("Normal"));
  await button("Reset").click();
  await expect(priorities).toHaveText([
    "Normal",
    "High",
    "Normal",
    "High",
    "Low",
  ]);
  await expect(button("Undo")).toBeDisabled();
});

test("a narrow Fill Down review scrolls to the last destination by keyboard", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const { button, action, dialog } = await openPriorities(page);
  await button("16 cells").click();
  await action.click();
  const list = dialog.getByRole("list", { name: "15 destinations" });
  await expect(list).toHaveAttribute("tabindex", "0");
  // The guide's typography must not indent the destination list, clip
  // proposed values or break a short priority across multiple lines.
  expect(
    await list.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  const normal = list.getByText("Normal", { exact: true }).first();
  expect(
    await normal.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getClientRects().length;
    }),
  ).toBe(1);
  await page.keyboard.press("Tab");
  await expect(list).toBeFocused();
  await list.press("End");
  await expect(list.getByText("Order 0017")).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole("region", { name: /Source/ })).toBeInViewport({
    ratio: 1,
  });
  await expect(
    dialog.getByRole("button", { name: /Fill \d+ cells/ }),
  ).toBeInViewport({ ratio: 1 });
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(12);
  expect(box.x + box.width).toBeLessThanOrEqual(308);
  await list.press("Escape");
  await expect(dialog).toBeHidden();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("Fill Down points from the old value to the new one under RTL in the built guide", async ({
  page,
}) => {
  const { action, dialog } = await openPriorities(page);
  await page.locator('[data-example-id="fill-down"]').evaluate((example) => {
    example.setAttribute("dir", "rtl");
  });
  await action.click();
  const row = dialog.getByRole("listitem").first();
  const before = row.getByText("Normal", { exact: true });
  const after = row.getByText("High", { exact: true });
  await expect(before).toBeVisible();
  expect((await before.boundingBox())!.x).toBeGreaterThan(
    (await after.boundingBox())!.x,
  );
  expect(
    await row
      .locator("svg")
      .evaluate(
        (arrow) =>
          new DOMMatrix(
            getComputedStyle(arrow).transform === "none"
              ? undefined
              : getComputedStyle(arrow).transform,
          ).a,
      ),
  ).toBeLessThan(0);
});
