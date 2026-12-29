import { expect, test, type Locator, type Page } from "@playwright/test";
import { columnParts, waitForGridReady } from "./helpers";

async function openOrders(page: Page) {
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
  const priority = (id: string) => columnParts(grid, "priority", id).cell;
  const source = priority("0002");
  const handle = source.locator("[data-pretable-fill-handle]");
  const feedback = example.locator("[data-pretable-fill-feedback]");
  const preview = grid.locator("[data-pretable-fill-preview]");
  const selected = grid.getByRole("gridcell", { selected: true });
  const dialog = page.getByRole("dialog", { name: "Fill Down" });
  const confirm = dialog.getByRole("button", { name: "Fill 2 cells" });

  async function press() {
    await expect(source).toBeFocused();
    await expect(handle).toBeVisible();
    await handle.hover();
    await page.mouse.down();
  }

  async function moveTo(cell: Locator) {
    const box = (await cell.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {
      steps: 6,
    });
  }

  async function drag() {
    await press();
    await moveTo(priority("0005"));
    await expect(feedback).toHaveText("3 destinations");
    await expect(preview).toHaveText(["Normal", "High", "Low"]);
  }

  await expect(selected).toHaveCount(4);
  await expect(handle).toHaveCount(0);
  return {
    example,
    grid,
    priority,
    button,
    source,
    handle,
    feedback,
    preview,
    selected,
    dialog,
    confirm,
    press,
    moveTo,
    drag,
  };
}

test("a drag previews only destinations and a confirmed fill is one edit", async ({
  page,
}) => {
  const {
    grid,
    source,
    selected,
    button,
    feedback,
    preview,
    dialog,
    confirm,
    drag,
    moveTo,
  } = await openOrders(page);
  await source.click();
  await expect(source).toHaveAccessibleDescription(
    /select a range and choose Fill Down/,
  );
  await drag();
  await expect(selected).toHaveText(["High"]);
  await expect(dialog).toBeHidden();
  // A correction over a different column keeps the original field.
  await moveTo(columnParts(grid, "amount", "0004").cell);
  await expect(feedback).toHaveText("2 destinations");
  await expect(preview).toHaveText(["Normal", "High"]);
  await moveTo(columnParts(grid, "amount", "0005").cell);
  await page.mouse.up();
  const heading = dialog.getByRole("heading", { name: "Fill Down" });
  await expect(heading).toBeFocused();
  await expect(feedback).toBeHidden();
  await expect(preview).toHaveCount(0);
  await expect(dialog.getByRole("listitem")).toHaveText([
    /Order 0003.*Normal.*High/,
    /Order 0004.*Already matches/,
    /Order 0005.*Low.*High/,
  ]);
  await heading.press("Enter");
  const priorities = columnParts(grid, "priority").cell;
  const before = ["Normal", "High", "Normal", "High", "Low"];
  const after = ["Normal", "High", "High", "High", "High"];
  await expect(priorities).toHaveText(before);
  await confirm.click();
  await expect(priorities).toHaveText(after);
  await button("Undo edit").click();
  await expect(priorities).toHaveText(before);
  await expect(selected).toHaveCount(4);
  await button("Redo edit").click();
  await expect(priorities).toHaveText(after);
});

test("Escape, returning to the source and dropping outside keep the single cell", async ({
  page,
}) => {
  const {
    grid,
    source,
    button,
    feedback,
    preview,
    selected,
    dialog,
    drag,
    moveTo,
  } = await openOrders(page);
  await source.click();
  for (const exit of ["Escape", "source", "outside"]) {
    await drag();
    if (exit === "Escape") await page.keyboard.press("Escape");
    if (exit === "source") await moveTo(source);
    if (exit === "outside") await moveTo(columnParts(grid, "priority").header);
    await page.mouse.up();
    await expect(feedback).toBeHidden();
    await expect(preview).toHaveCount(0);
    await expect(source).toBeFocused();
    await expect(selected).toHaveCount(1);
    await expect(dialog).toBeHidden();
    await expect(button("Undo")).toBeDisabled();
  }
  await drag();
  await page.mouse.up();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(selected).toHaveCount(4);
  await expect(source).toBeFocused();
});

test("edge scrolling refuses 0018 and recovers a 15-destination review at 0017", async ({
  page,
}) => {
  const { grid, source, button, priority, press, dialog, feedback, preview } =
    await openOrders(page);
  await button("Try dragging").click();
  async function overshoot() {
    await press();
    const pageTop = await page.evaluate(() => scrollY);
    const edge = await grid.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return {
        x: rect.x + rect.width / 2,
        y: rect.y + el.clientTop + el.clientHeight - 3,
      };
    });
    await page.mouse.move(edge.x, edge.y, { steps: 10 });
    await expect(feedback).toHaveText(
      "Up to 15 destinations. Drag back to shorten.",
      { timeout: 10000 },
    );
    await expect(preview).toHaveCount(0);
    expect(await page.evaluate(() => scrollY)).toBe(pageTop);
    expect(await grid.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  }
  await overshoot();
  await page.mouse.up();
  await expect(dialog).toBeHidden();
  await expect(source).toBeFocused();
  await expect(button("Undo")).toBeDisabled();
  await overshoot();
  // Row 0018 may only just have entered the bottom 24px scroll band.
  // Aim near the top of 0017 so that the pointer leaves that band.
  const last = (await priority("0017").boundingBox())!;
  await page.mouse.move(last.x + last.width / 2, last.y + 4);
  await expect(feedback).toHaveText("From Order 0002 · 15 destinations");
  await page.mouse.up();
  const list = dialog.getByRole("list", { name: "15 destinations" });
  await expect(list.getByRole("listitem").last()).toContainText("Order 0017");
  await expect(list).not.toContainText("Order 0018");
});

test("locked matches block a drag and a changed source requires confirmation again", async ({
  page,
}) => {
  const { source, button, priority, dialog, confirm, drag } =
    await openOrders(page);
  const close = dialog.getByRole("button", { name: "Close" });
  await button("Locked match").click();
  await source.click();
  await drag();
  const lock = await priority("0004").evaluate((el) => ({
    label: getComputedStyle(el, "::before").content,
    outline: getComputedStyle(el, "::after").borderInlineStartStyle,
  }));
  expect(lock).toEqual({ label: '"Locked"', outline: "dashed" });
  await page.mouse.up();
  await confirm.click();
  await expect(dialog).toContainText("Order 0004 is locked.");
  await close.click();
  await expect(button("Undo")).toBeDisabled();
  await expect(priority("0003")).toHaveText("Normal");
  await expect(priority("0005")).toHaveText("Low");

  await button("Source changes").click();
  await source.click();
  await drag();
  await page.mouse.up();
  await confirm.click();
  await expect(close).toBeFocused();
  await expect(dialog).not.toContainText("High");
  await dialog.getByRole("button", { name: "Review again" }).click();
  await expect(
    dialog.getByRole("region", { name: /Source · Order 0002/ }),
  ).toContainText("Normal");
  await expect(priority("0005")).toHaveText("Low");
  await confirm.click();
  await expect(priority("0005")).toHaveText("Normal");
});

test("the keyboard alternative opens the same review from a single source", async ({
  page,
  browserName,
}) => {
  const { button, source, handle, selected, dialog, confirm } =
    await openOrders(page);
  await button("Try dragging").press("Space");
  await expect(source).toBeFocused();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+ArrowDown");
  await expect(selected).toHaveCount(4);
  await expect(handle).toHaveCount(0);
  // WebKit on macOS includes native buttons in tab order with Option held.
  if (browserName === "webkit" && process.platform === "darwin")
    await page.keyboard.press("Alt+Shift+Tab");
  else await page.keyboard.press("Shift+Tab");
  await expect(button("Fill Down")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(confirm).toBeVisible();
  await expect(dialog.getByRole("listitem").last()).toContainText("Order 0005");
  await page.keyboard.press("Escape");
  await expect(selected).toHaveCount(4);
});

test("the RTL handle sits inside the left edge and the review fits at 320px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const { example, grid, handle, source, drag, dialog } =
    await openOrders(page);
  await example.evaluate((el) => el.setAttribute("dir", "rtl"));
  await expect(grid).toHaveAttribute("aria-colcount", "3");
  await source.click();
  await expect(handle).toBeVisible();
  const corner = (await handle.boundingBox())!;
  const cell = (await source.boundingBox())!;
  expect(corner.width).toBe(24);
  expect(corner.height).toBe(24);
  expect(Math.abs(corner.x - cell.x)).toBeLessThanOrEqual(1);
  await drag();
  await page.mouse.up();
  await expect(dialog).toBeVisible();
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(12);
  expect(box.x + box.width).toBeLessThanOrEqual(308);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
