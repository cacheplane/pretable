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
  // The example bundle loads only after its preview enters the viewport.
  await expect(button("Pivot")).toBeVisible({ timeout: 20_000 });
  return { figure, button, cell, dialog: page.getByRole("dialog") };
}

async function checkAlignment(figure: Locator, measures = 1) {
  const edges = await figure
    .getByRole("grid")
    .getByRole("row")
    .evaluateAll((rows) =>
      rows.map((row) =>
        Array.from(row.children)
          .slice(1)
          .map((el) => {
            const { left, right } = el.getBoundingClientRect();
            // Firefox's edges differ between rows by a hundred-thousandth of a
            // pixel, where Chromium's and WebKit's are equal.
            const round = (edge: number) => Math.round(edge * 100) / 100;
            return { left: round(left), right: round(right) };
          }),
      ),
    );
  if (measures > 1) {
    const groups = edges.shift();
    const leaves = edges[0]!;
    expect(groups).toEqual(
      [0, 1, 2].map((i) => ({
        left: leaves[i * measures]!.left,
        right: leaves[(i + 1) * measures - 1]!.right,
      })),
    );
  }
  // The comparison has only West. The single-measure example also has East.
  expect(edges).toHaveLength(measures > 1 ? 3 : 4);
  expect(edges[0]).toHaveLength(3 * measures);
  for (const row of edges.slice(1)) expect(row).toEqual(edges[0]);
}

test("compares orders and amounts, inspecting the weighted total by keyboard", async ({
  page,
}) => {
  const { figure, button, cell, dialog } = await example(page);
  await button("Pivot").click();
  await expect(cell(/^West, Q2, Average/)).toHaveText("30");
  await button("Compare measures").click();
  const grid = figure.getByRole("grid");
  const first = cell(/^West, Q1, Count records/);
  const average = cell(/^West, All quarters, Average/);
  await expect(first).toHaveText("1");
  await expect(
    grid.getByRole("row").first().getByRole("columnheader"),
  ).toHaveText(["Quarter", "Q1", "Q2", "Total"]);
  await expect(
    grid.getByRole("row").nth(1).getByRole("columnheader"),
  ).toHaveText([
    "Region",
    "Count records",
    "Average Amount",
    "Count records",
    "Average Amount",
    "Count records",
    "Average Amount",
  ]);
  await expect(cell(/^West, Q1, Average/)).toHaveText("$100");
  await expect(cell(/^West, Q2, Count records/)).toHaveText("3");
  await expect(cell(/^West, Q2, Average/)).toHaveText("$20");
  await checkAlignment(figure, 2);
  const report = figure.locator('[data-pretable-pivot="report"]');
  const pane = figure.locator("[data-pretable-tool-pane]");
  const settings = figure.locator('[data-pretable-pivot="settings"]');
  const bottom = (locator: Locator) =>
    locator.evaluate((el) => el.getBoundingClientRect().bottom);
  expect(await bottom(pane)).toBeCloseTo(await bottom(report), 0);
  expect(await bottom(settings)).toBeCloseTo(await bottom(report), 0);
  const widthHint = settings.getByText("4 data columns + 2 totals");
  await expect(widthHint).toBeInViewport({ ratio: 1 });

  const tab = figure.getByRole("tab", { name: /Pivot settings/ });
  await tab.click();
  await expect(pane).toHaveCount(0);
  await expect
    .poll(() => grid.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBe(0);
  await checkAlignment(figure, 2);

  await first.press("ArrowRight");
  await expect(cell(/^West, Q1, Average/)).toBeFocused();
  await page.keyboard.press("End");
  await expect(average).toBeFocused();
  await expect(average).toHaveText("$40");
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveAccessibleName(
    /West, All quarters, Average.*\$40/,
  );
  await expect(dialog.locator("tbody tr")).toHaveCount(4);
  await page.keyboard.press("Escape");
  await expect(average).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  const count = cell(/^West, All quarters, Count records/);
  await expect(count).toBeFocused();
  await expect(count).toHaveText("4");
  await page.keyboard.press("Space");
  await expect(dialog).toContainText("4 matches, 4 contributors");
  await page.keyboard.press("Escape");
  await expect(count).toBeFocused();

  await button("Add missing amount").click();
  await expect(count).toHaveText("5");
  await expect(average).toHaveText("$40");
  await average.press("Enter");
  await expect(dialog).toContainText("5 matches, 4 contributors");
  await expect(dialog).toContainText("Missing value");
  await page.keyboard.press("Escape");
  await button("Six orders").click();
  await expect(cell(/^West, Q2, Average/)).toHaveText("30");
  await checkAlignment(figure);
});

test("keeps the focused value and grand total clear of sticky tiers in a short report", async ({
  page,
}) => {
  const { figure, button, cell } = await example(page);
  await button("Pivot").click();
  await button("Compare measures").click();
  const first = cell(/^West, Q1, Count records/);
  const grand = cell(/Grand total, Average Amount/);
  await expect(first).toHaveText("1");
  await figure.getByRole("tab", { name: /Pivot settings/ }).click();
  const report = figure.locator('[data-pretable-pivot="report"]');
  // IntersectionObserver alone cannot detect sticky rows covering a cell.
  async function checkVisible(target: Locator) {
    await expect(target).toBeFocused();
    await expect
      .poll(() =>
        target.evaluate((el) => {
          const box = el.getBoundingClientRect();
          return el.contains(
            document.elementFromPoint(
              box.x + box.width / 2,
              box.y + box.height / 2,
            ),
          );
        }),
      )
      .toBe(true);
  }
  for (const height of [180, 148]) {
    await report.evaluate((el, px) => {
      el.style.height = px + "px";
      el.scrollIntoView({ block: "center" });
    }, height);
    await first.press("Control+Home");
    await checkVisible(first);
    await page.keyboard.press("Control+End");
    await checkVisible(grand);
    await page.keyboard.press("Control+Home");
    await checkVisible(first);
  }
});

test("cancels a reordered draft and applies another measure in the narrow drawer", async ({
  page,
}) => {
  const { figure, button, cell, dialog } = await example(page);
  await button("Compare measures").click();
  await button("Pivot").click();
  const tab = figure.getByRole("tab", { name: /Pivot settings/ });
  const first = cell(/^West, Q1, Count records/);
  await expect(first).toHaveAttribute("aria-colindex", "2");
  await button("Move down Count records").press("Enter");
  const measures = figure.getByRole("combobox", { name: "Measure" });
  await expect(measures.nth(1)).toBeFocused();
  await expect(first).toHaveAttribute("aria-colindex", "2");
  await button("Cancel").click();
  await expect(tab).toBeFocused();
  await page.setViewportSize({ width: 420, height: 850 });
  await tab.click();
  await expect(dialog).toBeVisible();
  await expect(measures.first()).toHaveValue("count");
  await expect(measures.nth(1)).toHaveValue("avg");
  await button("Add measure").click();
  await expect(measures.last()).toHaveValue("sum");
  await button("Move down Count records").click();
  await button("Apply").click();
  await expect(dialog).toHaveCount(0);
  await expect(first).toHaveAttribute("aria-colindex", "3");
  await checkAlignment(figure, 3);
  await first.press("End");
  const sum = cell(/^West, All quarters, Sum/);
  await expect(sum).toBeFocused();
  await expect(sum).toHaveText("$160");
  await expect
    .poll(() => figure.getByRole("grid").evaluate((el) => el.scrollLeft))
    .toBeGreaterThan(0);
  await checkAlignment(figure, 3);
  await page.keyboard.press("Home");
  await expect(cell(/^West, Q1, Average/)).toBeFocused();
});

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
  // The article puts its tables in a scroll box and spaces its headings. Keep
  // those styles on prose and let the component style its own records.
  await expect(page.locator(".docs-prose .docs-table").first()).toHaveCSS(
    "overflow-x",
    "auto",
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
