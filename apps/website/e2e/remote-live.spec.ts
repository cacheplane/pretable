import { expect, test } from "@playwright/test";

test("live rates pause, catch up in place and clear selection on refresh", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/docs/server-data/remote#follow-live-values");
  const demo = page.locator('[data-example-id="remote-live"]');
  await demo.scrollIntoViewIfNeeded();
  const grid = demo.getByRole("treegrid", {
    name: "Live parcel rates by region",
  });
  const button = (name: string) =>
    demo.getByRole("button", { name, exact: true });
  const status = demo.locator("[data-pretable-remote-updates]");
  await expect(status).toContainText("Live", { timeout: 15_000 });
  await grid.getByRole("button", { name: /Central/ }).click();
  const row = grid.getByRole("row").filter({ hasText: "Chicago" });
  const selected = row.getByRole("checkbox");
  const rate = row.getByRole("gridcell").last();
  await selected.check();
  await button("Pause").focus();
  await page.keyboard.press("Enter");
  await expect(button("Resume")).toBeFocused();
  const paused = await rate.innerText();
  await expect(status).toContainText("Updates available", { timeout: 15_000 });
  await expect(rate).toHaveText(paused);
  const preview = demo.getByRole("tabpanel");
  expect(
    await preview.evaluate((panel) => panel.scrollHeight - panel.clientHeight),
  ).toBeLessThanOrEqual(1);
  await button("Resume").click();
  await expect(rate).not.toHaveText(paused, { timeout: 15_000 });
  await expect(selected).toBeChecked();
  await expect(status).toContainText("Live");
  await button("Refresh").click();
  await expect(
    demo.getByRole("button", { name: "Clear selection" }),
  ).toHaveCount(0);
  await expect(status).toContainText("Live", { timeout: 15_000 });
  await expect(grid.getByRole("button", { name: /Central/ })).toBeVisible();
});
