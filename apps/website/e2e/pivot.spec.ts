import { expect, test, type Locator, type Page } from "@playwright/test";

test.use({
  viewport: { width: 1600, height: 1000 },
  contextOptions: { reducedMotion: "reduce" },
});

async function example(page: Page) {
  await page.goto("/docs/grid/pretable-surface", {
    waitUntil: "domcontentloaded",
  });
  const figure = page.locator('[data-example-id="local-pivot"]');
  await expect(figure).toBeAttached();
  await figure.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const button = (name: string) =>
    figure.getByRole("button", { name, exact: true });
  const cell = (name: RegExp) => figure.getByRole("gridcell", { name });
  await expect(button("Pivot")).toBeVisible();
  return { figure, button, cell, dialog: page.getByRole("dialog") };
}

async function checkAlignment(figure: Locator) {
  const edges = await figure
    .getByRole("grid")
    .getByRole("row")
    .evaluateAll((rows) =>
      rows.map((row) =>
        Array.from(row.children)
          .slice(1)
          .map((el) => el.getBoundingClientRect().right),
      ),
    );
  expect(edges).toHaveLength(4);
  expect(edges[0]).toHaveLength(3);
  for (const row of edges.slice(1)) expect(row).toEqual(edges[0]);
}

test("reconciles fulfilled orders, navigates totals and preserves drafts while inspecting", async ({
  page,
}) => {
  const { figure, button, cell, dialog } = await example(page);
  await button("Pivot").click();
  const tab = figure.getByRole("tab", { name: /Pivot settings/ });
  const west = cell(/^West, Q2,/);
  await expect(west).toHaveText("30");
  await expect(cell(/^East, Q1,/)).toHaveText("0");
  await cell(/^East, Q2,.*No matching records/).press("Enter");
  await expect(dialog).toHaveCount(0);
  await checkAlignment(figure);
  const handle = figure.getByRole("separator", { name: "Resize tool panel" });
  const initial = await handle.getAttribute("aria-valuenow");
  await handle.press("Home");
  await expect(handle).not.toHaveAttribute("aria-valuenow", initial!);
  await checkAlignment(figure);
  await tab.click();
  await expect(handle).toHaveCount(0);
  await checkAlignment(figure);
  await tab.click();
  await west.press("End");
  const total = cell(/^West, All quarters,/);
  await expect(total).toBeFocused();
  await expect(total).toHaveText("25");
  await page.keyboard.press("Control+End");
  const grand = cell(/Grand total/);
  await expect(grand).toBeFocused();
  await expect(grand).toHaveText("20");
  await page.keyboard.press("Enter");
  await expect(dialog.locator("tbody tr")).toHaveCount(5);
  await expect(dialog).not.toContainText("900");
  await page.keyboard.press("Escape");
  await expect(grand).toBeFocused();
  await page.keyboard.press("Home");
  await expect(cell(/^All regions, Q1,/)).toBeFocused();
  await expect(cell(/^All regions, Q1,/)).toHaveText("5");
  await button("Swap").click();
  await expect(tab).toHaveAccessibleName(/Unapplied/);
  await west.click();
  await expect(dialog).toContainText("3 matches, 3 contributors");
  await page.setViewportSize({ width: 420, height: 850 });
  await expect(figure.locator("[data-pretable-pane-resize]")).toHaveCount(0);
  await expect(dialog).toHaveAccessibleName(/West, Q2/);
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(west).toBeFocused();
  await expect(dialog).toHaveCount(0);
  await tab.click();
  await expect(dialog.getByRole("combobox", { name: "Rows" })).toHaveValue(
    "quarter",
  );
  await button("Apply").click();
  await expect(dialog).toHaveCount(0);
  await expect(tab).toBeFocused();
  await expect(cell(/^Q2, West,/)).toHaveText("30");

  await button("Table").click();
  await button("Pivot").click();
  await expect(cell(/^Q2, West,/)).toHaveText("30");
  await expect(dialog).toHaveCount(0);
  await expect(tab).toBeFocused();
});

test("replaces stale records, explains excluded amounts and withdraws access", async ({
  page,
}) => {
  const { figure, button, cell, dialog } = await example(page);
  await button("Pivot").click();
  const filters = 'Source filters · Status equals "Fulfilled"';
  await expect(figure.getByText(filters, { exact: true })).toBeVisible();
  await cell(/^West, Q2,/).click();
  await expect(dialog.getByText(filters, { exact: true })).toBeVisible();
  await expect(dialog.locator("tbody tr")).toHaveCount(3);
  // The article uses a scrollable block table and display headings. Keep
  // those styles on prose and let the component style its own records.
  await expect(page.locator(".docs-prose table").first()).toHaveCSS(
    "display",
    "block",
  );
  await expect(dialog.getByRole("heading")).toHaveCSS("margin-top", "0px");
  await expect(dialog.locator("p")).toHaveCSS("margin-top", "16px");
  await expect(dialog.locator("p")).toHaveCSS("margin-bottom", "16px");
  await expect(dialog.getByRole("table")).toHaveCSS("display", "table");
  await expect(dialog.getByRole("columnheader", { name: "Amount" })).toHaveCSS(
    "text-align",
    "end",
  );
  // Simulate incoming changes from the host while the native modal makes its controls inert.
  await button("Add missing amount").dispatchEvent("click");
  await expect(dialog).toContainText("Source data changed");
  await expect(dialog.locator("tbody tr")).toHaveCount(0);
  await button("Reopen").click();
  await expect(dialog).toContainText("4 matches, 3 contributors");
  await expect(dialog).toContainText("Missing value");
  await expect(dialog).toHaveAccessibleName(/Average.*30,/);
  await page.keyboard.press("Escape");
  await figure.getByRole("combobox", { name: "Measure" }).selectOption("count");
  await button("Apply").click();
  const count = cell(/^West, Q2, Count rows/);
  await expect(count).toHaveText("4");
  await count.click();
  await expect(dialog).toContainText("4 matches, 4 contributors");
  await button("Revoke inspection").dispatchEvent("click");
  await expect(dialog).toHaveCount(0);
  await expect(button("Pivot")).toHaveCount(0);
  await expect(figure.getByRole("grid", { name: "Orders" })).toBeVisible();
});

test("pages through 201 matches and returns to the scrolled table", async ({
  page,
}) => {
  const { figure, button, cell, dialog } = await example(page);
  await button("Load 201 orders").click();
  const table = figure.getByRole("grid", { name: "Orders" });
  await expect
    .poll(() =>
      table.evaluate((el) => {
        el.scrollTop = 800;
        return el.scrollTop;
      }),
    )
    .toBe(800);
  await button("Pivot").click();
  const origin = cell(/^West, Q2,.*201 matches/);
  await origin.press("Enter");
  for (const [start, end] of [
    [1, 100],
    [101, 200],
    [201, 201],
  ] as const) {
    if (start === 101) await button("Next").press("Enter");
    if (start === 201) await page.keyboard.press("Enter");
    await expect(dialog).toContainText(start + "–" + end);
    if (start > 1)
      await expect(button(start === 201 ? "Previous" : "Next")).toBeFocused();
    const rows = dialog.locator("tbody tr");
    await expect(rows).toHaveCount(end - start + 1);
    await expect(rows.first()).toContainText("Order " + start);
    await expect(rows.last()).toContainText("Order " + end);
  }
  await expect(button("Next")).toBeDisabled();
  await page.keyboard.press("Enter");
  await expect(dialog).toContainText("101–200");
  await expect(button("Previous")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog).toContainText("1–100");
  await expect(button("Next")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(origin).toBeFocused();
  await button("Table").click();
  await expect(table).toBeVisible();
  await expect.poll(() => table.evaluate((el) => el.scrollTop)).toBe(800);
});

test("rebuilds the last applied pivot on return until access changes", async ({
  page,
}) => {
  const { figure, button, cell, dialog } = await example(page);
  await button("Pivot").click();
  await expect(cell(/^West, Q2,/)).toHaveText("30");
  await button("Swap").click();
  const measure = figure.getByRole("combobox", { name: "Measure" });
  await measure.selectOption("count");
  await button("Apply").click();
  const count = cell(/^Q2, West, Count rows/);
  await expect(count).toHaveText("3");

  // An abandoned draft must not replace the applied report.
  await button("Swap").click();
  await measure.selectOption("avg");
  await button("Table").click();
  await button("Add missing amount").click();
  await button("Pivot").click();
  await expect(count).toHaveText("4");
  await expect(measure).toHaveValue("count");
  await expect(figure.getByRole("combobox", { name: "Rows" })).toHaveValue(
    "quarter",
  );
  await count.press("Enter");
  await expect(dialog.locator("tbody tr")).toHaveCount(4);
  await page.keyboard.press("Escape");

  await button("Table").click();
  await button("Revoke inspection").click();
  await expect(button("Pivot")).toHaveCount(0);
  await button("Allow inspection").click();
  await button("Pivot").click();
  await expect(cell(/^West, Q2, Average/)).toHaveText("30");
  await expect(measure).toHaveValue("avg");
});
