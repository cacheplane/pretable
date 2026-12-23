import { expect, test, type Page } from "@playwright/test";
import type {} from "../src/remote-harness";

// The bench matrix collects all specs, including this independent fixture.
test.skip(
  [
    "PRETABLE_BENCH_ADAPTER",
    "PRETABLE_BENCH_SCENARIO",
    "PRETABLE_BENCH_SCALE",
    "PRETABLE_BENCH_SCRIPT",
    "PRETABLE_BENCH_ROW_MODEL_GATE",
  ].some((key) => process.env[key] !== undefined),
  "Remote interactions run outside the benchmark matrix.",
);

function grid(page: Page) {
  return page.getByRole("treegrid", { name: "Store orders" });
}

function viewport(page: Page) {
  return grid(page).locator("[data-pretable-scroll-viewport]");
}

function row(page: Page, index: number) {
  return grid(page).locator(`[role="row"][aria-rowindex="${index + 2}"]`);
}

function orderCell(page: Page, index: number) {
  return row(page, index).locator('[data-pretable-remote-column="1"]');
}

function store(page: Page, index: number) {
  return grid(page).getByRole("button", {
    name: `Store ${index} (4)`,
    exact: true,
  });
}

// macOS WebKit skips native buttons on plain Tab by default.
function tabToButton(browserName: string) {
  return browserName === "webkit" && process.platform === "darwin"
    ? "Alt+Tab"
    : "Tab";
}

function inspect(page: Page) {
  return page.evaluate(() => window.__pretableRemoteHarness!.inspect());
}

async function complete(page: Page, success: boolean) {
  // Navigation can finish before the effect that installs the test controls.
  await expect
    .poll(() =>
      page.evaluate(() => window.__pretableRemoteHarness?.inspect().waiting),
    )
    .toBe(true);
  await page.evaluate(
    (ok) => window.__pretableRemoteHarness!.complete(ok),
    success,
  );
}

async function enterPendingBranch(page: Page) {
  await page.goto("/?remote=1&hold=branch");
  const parent = store(page, 0);
  await expect(parent).toHaveAttribute("aria-expanded", "false");
  await orderCell(page, 0).click();
  await expect(orderCell(page, 0)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(parent).toHaveAttribute("aria-expanded", "true");
  await expect(grid(page)).toHaveAttribute("aria-rowcount", "1000005");
  await expect(row(page, 1)).toContainText(/Loading/i);
  await expect(orderCell(page, 0)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(viewport(page)).toBeFocused();
  await expect(page.locator('[aria-live="polite"]')).toHaveText(/loading/i);
}

test("reader root failure offers keyboard Retry after five seconds", async ({
  page,
  browserName,
}) => {
  await page.clock.install();
  await page.goto("/?remote=1&reader=root-failure");
  await expect(grid(page)).toHaveAttribute("aria-busy", "true");
  await page.clock.fastForward(5_000);
  const retry = page.getByRole("button", { name: "Retry" });
  await expect(retry).toBeEnabled();
  await page.keyboard.press(tabToButton(browserName));
  await expect(
    page.getByRole("button", { name: "Refresh", exact: true }),
  ).toBeFocused();
  await page.keyboard.press(tabToButton(browserName));
  await expect(retry).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(store(page, 0)).toBeInViewport();
  await expect(viewport(page)).toBeFocused();
});

for (const outcome of ["failure", "success"]) {
  test(`reader branch ${outcome} starts its delay on Down into a loading row`, async ({
    page,
    browserName,
  }) => {
    await page.clock.install();
    await page.goto(`/?remote=1&reader=branch-${outcome}`);
    await expect(store(page, 0)).toBeInViewport();
    await viewport(page).focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowRight");
    await expect(store(page, 0)).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("ArrowRight");
    await expect(orderCell(page, 0)).toBeFocused();
    await page.clock.fastForward(20_000);
    await expect(row(page, 1)).toContainText(/Loading/i);
    await page.keyboard.press("ArrowDown");
    await expect(viewport(page)).toBeFocused();
    await expect(page.getByRole("status")).toHaveText("Loading row 2.");
    await page.clock.fastForward(5_000);

    if (outcome === "failure") {
      await expect(page.getByRole("status")).toContainText(/retry/i);
      await expect(viewport(page)).toBeFocused();
      await page.keyboard.press(tabToButton(browserName));
      await expect(
        grid(page).getByRole("button", { name: "Retry" }),
      ).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(orderCell(page, 1)).toHaveText("Order 0");
      await expect(viewport(page)).toBeFocused();
    } else {
      await expect(orderCell(page, 1)).toHaveText("Order 0");
      await expect(orderCell(page, 1)).toBeFocused();
      await page.clock.fastForward(10_000);
      await expect(store(page, 0)).toHaveAttribute("aria-expanded", "false");
      await expect(orderCell(page, 0)).toBeFocused();
    }
  });
}

test("root failure and Retry keep the body unindexed until the session opens", async ({
  page,
}) => {
  await page.goto("/?remote=1&hold=root");
  await expect(grid(page)).toHaveAttribute("aria-rowcount", "-1");
  await expect(grid(page)).toHaveAttribute("aria-busy", "true");
  await expect(grid(page).getByRole("columnheader")).toHaveCount(2);
  await expect(grid(page).getByRole("row")).toHaveCount(1);
  await expect(page).toMatchAriaSnapshot(`
    - status: Loading…
    - treegrid "Store orders"
  `);
  await complete(page, false);
  const retry = page.getByRole("button", { name: "Retry" });
  await expect(retry).toBeEnabled();
  await expect(page).toMatchAriaSnapshot(`
    - status: /Refresh failed/
    - button "Retry"
    - treegrid "Store orders"
  `);
  await expect(grid(page)).toHaveAttribute("aria-rowcount", "-1");
  await expect(viewport(page).getByRole("row")).toHaveCount(0);
  await retry.click();
  await expect(store(page, 0)).toBeInViewport();
  await expect(grid(page)).toHaveAttribute("aria-rowcount", "1000001");
  expect((await inspect(page)).opens).toBe(2);
});

test("keyboard Retry after a failed open returns focus to the grid", async ({
  page,
}) => {
  await page.goto("/?remote=1&hold=root");
  await complete(page, false);
  await page.getByRole("button", { name: "Retry" }).press("Enter");
  await expect(store(page, 0)).toBeInViewport();
  await expect(viewport(page)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(row(page, 0).getByRole("gridcell").first()).toBeFocused();
});

test("loading slots keep their ranks and navigation restores the requested column", async ({
  page,
}) => {
  await enterPendingBranch(page);
  await expect(grid(page)).toHaveAttribute("aria-readonly", "true");
  await expect(grid(page)).not.toHaveAttribute("aria-busy", "true");
  await expect(row(page, 0)).toHaveAttribute("aria-level", "1");
  await expect(page).toMatchAriaSnapshot(`
    - status: Loading row 2.
    - treegrid "Store orders":
      - rowgroup:
        - row [expanded] [level=1]:
          - gridcell:
            - button "Store 0 (4)" [expanded]
        - row:
          - gridcell "Loading…"
        - row:
          - gridcell "Loading…"
        - row:
          - gridcell "Loading…"
        - row:
          - gridcell "Loading…"
        - row /Store 1/ [level=1]
  `);
  await expect(row(page, 5)).toContainText("Store 1");
  for (let rank = 1; rank <= 4; rank++) {
    const slot = row(page, rank);
    await expect(slot.getByRole("gridcell")).toHaveAttribute(
      "aria-colspan",
      "2",
    );
    await expect(slot.getByRole("gridcell")).toContainText(/Loading/i);
    await expect(slot).not.toHaveAttribute("aria-expanded");
    await expect(slot).not.toHaveAttribute("aria-selected");
    await expect(
      slot.locator("[aria-selected], [data-pretable-cell], input, button"),
    ).toHaveCount(0);
  }
  await complete(page, true);
  const child = orderCell(page, 1);
  await expect(child).toHaveText("Order 0");
  await expect(child).toBeFocused();
  await expect(row(page, 1)).toMatchAriaSnapshot(`
    - row [level=2]:
      - gridcell "Order 0"
  `);
  await expect(row(page, 1)).toHaveAttribute("aria-level", "2");
  await expect(row(page, 1)).toHaveAttribute("aria-posinset", "1");
  await expect(row(page, 1)).toHaveAttribute("aria-setsize", "4");
  await expect(row(page, 1)).not.toHaveAttribute("aria-expanded");
  await page.keyboard.press("Space");
  await expect(row(page, 1).getByRole("checkbox")).toBeChecked();

  await expect(row(page, 1)).toHaveAttribute("aria-selected", "true");
  await orderCell(page, 3).click({ modifiers: ["Shift"] });
  await expect(orderCell(page, 3)).toBeFocused();
  expect(await inspect(page)).toMatchObject({ selectedIds: 1, cellRanges: 1 });

  // An external collapse preserves grid focus, so the parent is the fallback.
  await page.evaluate(() => window.__pretableRemoteHarness!.collapse());
  await expect(orderCell(page, 0)).toBeFocused();
  await expect(grid(page)).toHaveAttribute("aria-rowcount", "1000001");
  await expect(row(page, 1)).toContainText("Store 1");
  await expect(row(page, 0)).toHaveAttribute("aria-expanded", "false");
  expect(await inspect(page)).toMatchObject({ selectedIds: 1, cellRanges: 0 });
  await store(page, 0).click();
  await expect(row(page, 1).getByRole("checkbox")).toBeChecked();
  expect((await inspect(page)).branchReads).toBe(1);
});

test("one failed child range exposes one keyboard Retry without taking focus", async ({
  page,
  browserName,
}) => {
  await enterPendingBranch(page);
  await complete(page, false);
  const retry = grid(page).getByRole("button", { name: /retry/i });
  await expect(retry).toHaveCount(1);
  await expect(
    row(page, 1).getByRole("button", { name: /retry/i }),
  ).toBeVisible();
  await expect(
    grid(page)
      .getByRole("gridcell")
      .filter({ hasText: /could not load/i }),
  ).toHaveCount(4);
  await expect(row(page, 5)).toContainText("Store 1");
  await expect(viewport(page)).toBeFocused();
  await expect(page.locator('[aria-live="polite"]')).toContainText(/retry/i);
  await expect(page).toMatchAriaSnapshot(`
    - status: Could not load row 2. Retry available.
    - treegrid "Store orders":
      - rowgroup:
        - row:
          - gridcell /Could not load/:
            - button "Retry"
        - row "Could not load"
        - row "Could not load"
        - row "Could not load"
        - row /Store 1/ [level=1]
  `);
  await page.keyboard.press(tabToButton(browserName));
  await expect(retry).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(orderCell(page, 4)).toHaveText("Order 3");
  await expect(retry).toHaveCount(0);
  await expect(viewport(page)).toBeFocused();
  expect(await inspect(page)).toMatchObject({
    branchReads: 2,
    opens: 1,
    selectedIds: 0,
  });
});

test("Retry preserves a scrolled viewport", async ({ page }) => {
  await page.goto("/?remote=1&hold=branch");
  await expect(store(page, 0)).toBeInViewport();
  const body = viewport(page);
  await body.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await expect(store(page, 999999)).toBeInViewport();
  const parent = store(page, 999995);
  await parent.click();
  await complete(page, false);
  const retry = body.getByRole("button", { name: "Retry" });
  await expect(retry).toBeInViewport();
  await retry.focus();
  expect(await body.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  const top = () => parent.evaluate((node) => node.getBoundingClientRect().top);
  const before = await top();
  await page.keyboard.press("Enter");
  await expect(orderCell(page, 999996)).toHaveText("Order 3999980");
  await expect(body).toBeFocused();
  expect(await top()).toBe(before);
});

for (const key of ["Escape", "Tab"]) {
  test(`${key} cancels pending navigation before a late completion`, async ({
    page,
    browserName,
  }) => {
    await enterPendingBranch(page);
    await page.keyboard.press(key === "Tab" ? tabToButton(browserName) : key);
    const target =
      key === "Tab"
        ? page.getByRole("button", { name: "Detach grid" })
        : viewport(page);
    await expect(target).toBeFocused();
    await complete(page, true);
    await expect(orderCell(page, 1)).toHaveText("Order 0");
    await expect(target).toBeFocused();
  });
}

test("a real click at the compressed scroll endpoint expands the last store", async ({
  page,
}) => {
  await page.goto("/?remote=1");
  await expect(store(page, 0)).toBeInViewport();
  const end = () =>
    viewport(page).evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
  await end();
  await expect(store(page, 999999)).toBeInViewport();
  await expect(store(page, 0)).toHaveCount(0);
  await expect(row(page, 999999)).toHaveAttribute("aria-posinset", "1000000");
  await expect(row(page, 999999)).toHaveAttribute("aria-setsize", "1000000");
  await store(page, 999999).click();
  await expect(grid(page)).toHaveAttribute("aria-rowcount", "1000005");
  await end();
  const last = orderCell(page, 1000003);
  await expect(last).toHaveText("Order 3999999");
  await expect(last).toBeInViewport();
  await last.click();
  await expect(last).toBeFocused();
  await expect(row(page, 1000003)).toHaveAttribute("aria-posinset", "4");
  await expect(row(page, 1000003)).toHaveAttribute("aria-setsize", "4");
  await expect(row(page, 1000003)).toMatchAriaSnapshot(`
    - row [level=2]:
      - gridcell "Order 3999999"
  `);
  await page.keyboard.press("ArrowUp");
  await expect(orderCell(page, 1000002)).toBeFocused();
  expect(await grid(page).getByRole("row").count()).toBeLessThan(50);
  expect((await inspect(page)).payloadEntries).toBeLessThan(256);
});

test("detaching releases view resources and remount reuses the external session", async ({
  page,
}) => {
  await page.goto("/?remote=1");
  await store(page, 0).click();
  await orderCell(page, 1).click();
  await page.keyboard.press("Space");
  await expect.poll(() => inspect(page)).toMatchObject({ selectedIds: 1 });
  await page.getByRole("button", { name: "Detach grid" }).click();
  await expect(grid(page)).toHaveCount(0);
  await expect
    .poll(() => inspect(page))
    .toMatchObject({
      state: "ready",
      listeners: 0,
      measurements: 0,
      selectedIds: 0,
      cellRanges: 0,
    });
  await page.getByRole("button", { name: "Attach grid" }).click();
  await expect(orderCell(page, 1)).toHaveText("Order 0");
  await expect(row(page, 1).getByRole("checkbox")).not.toBeChecked();
  expect(await inspect(page)).toMatchObject({ opens: 1, branchReads: 1 });
});

test("server totals stay aligned while a selected-row CSV excludes totals and collapsed records", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 850 });
  await page.goto("/?remote=1");
  const totals = page.locator('[data-pretable-summary-column="order"]');
  await expect(totals).toHaveText(["4000000", "4000000"]);
  await store(page, 0).click();
  await row(page, 1).getByRole("checkbox").check();
  await viewport(page).evaluate((el) => {
    el.scrollLeft = 100;
  });
  const order = orderCell(page, 1);
  await expect
    .poll(async () =>
      Math.abs(
        (await order.boundingBox())!.x -
          (await totals.first().boundingBox())!.x,
      ),
    )
    .toBeLessThan(1);
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export loaded selected rows" })
    .click();
  const stream = await (await download).createReadStream();
  let file = "";
  for await (const part of stream) file += part.toString();
  expect(file).toContain("Order 0");
  expect(file).not.toMatch(/Order 1|4000000|Store 0/);
  expect(file.trim().split(/\r?\n/)).toHaveLength(2);
  expect((await inspect(page)).branchReads).toBe(1);
});
