import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const path = "/docs/server-data/remote-grouped";
const customers = [
  "Alder Studio",
  "Beacon Labs",
  "Cedar Supply",
  "Delta Works",
  "Ember Foods",
  "Field House",
];
const east = Array.from({ length: 60 }, (_, i) => ({
  id: "ORD-" + (1001 + i),
  customer: customers[Math.floor(i / 10)]!,
  amount: 50 + ((i * 137) % 2300),
}));
const server = { timeout: 12_000 };

async function openOrders(page: Page) {
  await page.goto(path);
  const demo = page.locator('[data-example-id="remote-grouped"]');
  await demo.scrollIntoViewIfNeeded();
  const grid = demo.getByRole("treegrid", {
    name: "Orders by region and customer",
  });
  const region = demo.getByRole("combobox", { name: "Region" });
  const eastGroup = grid.getByRole("button", { name: /East.*6/ });
  const alder = grid.getByRole("button", { name: /Alder Studio.*10/ });
  await expect(eastGroup).toBeVisible(server);
  await region.selectOption("East");
  await expect(grid.getByRole("button", { name: /West.*6/ })).toHaveCount(
    0,
    server,
  );
  await expect(eastGroup).toBeVisible(server);
  return { demo, grid, region, eastGroup, alder };
}

test("server totals and order follow the query, including collapsed groups", async ({
  page,
}) => {
  const { demo, grid, eastGroup, alder } = await openOrders(page);
  const total = (scope: string) =>
    demo.locator(
      `[data-pretable-summary-scope="${scope}"] [data-pretable-summary-column="amount"]`,
    );
  await expect(total("filtered")).toContainText("66,090", server);
  await expect(total("all")).toContainText("284,160", server);
  await eastGroup.click();
  await alder.click();
  const firstOrder = grid.getByText(/^ORD-\d+$/).first();
  await expect(firstOrder).toHaveText("ORD-1010", server);
  await demo
    .getByRole("combobox", { name: "Order amount" })
    .selectOption("asc");
  // Compatible expansion intent survives reordering and refresh.
  await expect(alder).toHaveAttribute("aria-expanded", "true", server);
  await expect(firstOrder).toHaveText("ORD-1001", server);
  await expect(total("filtered")).toContainText("66,090", server);
});

test("retry recovers one range and refresh replaces an expired view", async ({
  page,
}) => {
  const { demo, grid, eastGroup, alder } = await openOrders(page);
  await demo.getByRole("button", { name: "Fail next load" }).click();
  await eastGroup.click();
  await grid
    .getByRole("button", { name: "Retry" })
    .first()
    .click({ timeout: 12_000 });
  await expect(alder).toBeVisible(server);
  await demo.getByRole("button", { name: "Expire next load" }).click();
  await alder.click();
  await expect(
    demo.getByRole("status").filter({ hasText: /Data expired/ }),
  ).toContainText(/Refresh required/i, server);
  await expect(alder).toBeVisible();
  await demo.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(demo.getByText(/Data expired/)).toHaveCount(0, server);
  await expect(alder).toBeEnabled(server);
  await expect(alder).toHaveAttribute("aria-expanded", "true", server);
  await expect(grid.getByText("ORD-1010")).toBeVisible(server);
});

test("the server downloads the original full result without loading hidden orders", async ({
  page,
}) => {
  const { demo, region, grid, eastGroup, alder } = await openOrders(page);
  await eastGroup.click();
  await alder.click();
  await expect(grid.getByText("ORD-1010")).toBeVisible(server);
  await alder.click();
  await expect(grid.getByText("ORD-1010")).toHaveCount(0);
  const reads: string[] = [];
  page.on("request", (request) => {
    if (
      request.url().endsWith("/api/docs/remote") &&
      request.postDataJSON()?.action === "read"
    )
      reads.push(request.url());
  });
  await demo.getByRole("button", { name: "Export all matching rows" }).click();
  const button = demo.getByRole("button", { name: "Download CSV" });
  await expect(button).toBeEnabled(server);
  expect(reads).toHaveLength(0);
  await region.selectOption("West");
  await expect(grid.getByRole("button", { name: /West.*6/ })).toBeVisible(
    server,
  );
  await expect(demo.getByText(/Previous view\./)).toBeVisible(server);
  const pending = page.waitForEvent("download", { timeout: 20_000 });
  await button.click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe("orders.csv");
  const rows = east.sort(
    (a, b) => a.customer.localeCompare(b.customer) || b.amount - a.amount,
  );
  expect(
    (await readFile(await download.path(), "utf8")).split(/\r?\n/),
  ).toEqual([
    "ID,Region,Customer,Amount",
    ...rows.map((row) => `${row.id},East,${row.customer},${row.amount}`),
  ]);
  await expect(page).toHaveURL(new RegExp(path + "$"));
});
