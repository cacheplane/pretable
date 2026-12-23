import { expect, test, type Page } from "@playwright/test";
import type {} from "../src/remote-live-fixture";

test.skip(
  ["ADAPTER", "SCENARIO", "SCALE", "SCRIPT", "ROW_MODEL_GATE"].some(
    (key) => process.env["PRETABLE_BENCH_" + key] !== undefined,
  ),
  "Remote interactions run outside the benchmark matrix.",
);

async function open(page: Page) {
  await page.goto("/?remote=1&live=1");
  await expect(page.getByRole("status")).toHaveText("Live");
  await page.getByRole("button", { name: "Store 0 (1000)" }).click();
  const viewport = page.locator("[data-pretable-scroll-viewport]");
  const amount = (index: number) =>
    viewport.locator(
      `[aria-rowindex="${index + 2}"] [data-pretable-remote-column="2"]`,
    );
  const totals = page.locator('[data-pretable-summary-column="amount"]');
  await expect(amount(2)).toHaveText("20");
  await expect(totals).toHaveText(["10000010", "10000050"]);
  await viewport.evaluate((el) => {
    el.scrollTop = 7;
  });
  return { amount, totals, viewport };
}

for (const key of ["Enter", "Space"]) {
  test(`${key} pauses and resumes once through a burst, preserving focus and Tab order`, async ({
    page,
    browserName,
  }) => {
    const { amount, totals, viewport } = await open(page);
    const toggle = page.getByRole("button", { name: "Pause" });
    await toggle.focus();
    const original = await toggle.elementHandle();
    await page.keyboard.press(key);
    await expect(page.getByRole("button", { name: "Resume" })).toBeFocused();
    await page.evaluate(() => window.__pretableRemoteLive!.change(2));
    await expect(page.getByRole("status")).toContainText(
      "Paused · Updates available",
    );
    expect((await inspect(page)).pulls).toBe(0);
    await expect(amount(2)).toHaveText("20");
    await expect(totals).toHaveText(["10000010", "10000050"]);
    await page.keyboard.press(key);
    await expect(toggle).toBeFocused();
    await expect(totals).toHaveText(["10000015", "10000060"]);
    await expect(amount(2)).toHaveText("25");
    expect(await original.evaluate((el) => document.activeElement === el)).toBe(
      true,
    );
    expect(await viewport.evaluate((el) => el.scrollTop)).toBe(7);
    expect(await inspect(page)).toMatchObject({ pulls: 1, target: 2 });
    await page.keyboard.press(
      browserName === "webkit" && process.platform === "darwin"
        ? "Alt+Tab"
        : "Tab",
    );
    await expect(page.getByRole("button", { name: "Refresh" })).toBeFocused();
  });
}

function inspect(page: Page) {
  return page.evaluate(() => window.__pretableRemoteLive!.inspect());
}

test("a checked order and focused amount survive both a value update and a totals-only update", async ({
  page,
}) => {
  const { amount, totals, viewport } = await open(page);
  const checkbox = viewport
    .locator('[aria-rowindex="4"]')
    .getByRole("checkbox");
  await amount(2).click();
  await page.keyboard.press("Space");
  await expect(checkbox).toBeChecked();
  const before = await inspect(page);

  // Inspect each DOM mutation batch through both publications. A blank or
  // mixed frame must fail even if a later render corrects the final text.
  const observations = await page.evaluateHandle(() => {
    const frames: string[][] = [];
    function observe() {
      const frame = Array.from(
        document.querySelectorAll(
          '[aria-rowindex="2"] [data-pretable-remote-column="2"], [aria-rowindex="4"] [data-pretable-remote-column="2"], [data-pretable-summary-column="amount"]',
        ),
        (node) => node.textContent?.trim() ?? "",
      );
      if (JSON.stringify(frames.at(-1)) !== JSON.stringify(frame))
        frames.push(frame);
    }
    const observer = new MutationObserver(observe);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    observe();
    return () => {
      observer.disconnect();
      return frames;
    };
  });
  for (const all of ["10000055", "10000060"]) {
    await amount(1).click();
    await amount(2).click({ modifiers: ["Shift"] });
    await expect(amount(2)).toBeFocused();
    expect((await inspect(page)).cellRanges).toBe(1);
    await page.evaluate(() => window.__pretableRemoteLive!.change());
    await expect(totals).toHaveText(["10000015", all]);
    await expect(page.getByRole("status")).toContainText(
      "Cell range cleared because values were updated.",
    );
    await expect(checkbox).toBeChecked();
    await expect(amount(2)).toBeFocused();
    expect(await viewport.evaluate((el) => el.scrollTop)).toBe(7);
    expect(await inspect(page)).toMatchObject({
      reads: before.reads,
      selectedIds: 1,
      cellRanges: 0,
    });
  }
  expect(await observations.evaluate((stop) => stop())).toEqual([
    ["10010", "20", "10000010", "10000050"],
    ["10015", "25", "10000015", "10000055"],
    ["10015", "25", "10000015", "10000060"],
  ]);
  expect((await inspect(page)).pulls).toBe(2);
  await page.getByRole("button", { name: "Refresh" }).press("Enter");
  await expect
    .poll(() => inspect(page))
    .toMatchObject({ opens: 2, selectedIds: 0, cellRanges: 0 });
});

test("resuming during reconnect waits for replay and gives Refresh focus on a gap", async ({
  page,
}) => {
  await open(page);
  const status = page.getByRole("status");
  const refresh = page.getByRole("button", { name: "Refresh" });
  await page.getByRole("button", { name: "Pause" }).press("Space");
  await page.evaluate(() => window.__pretableRemoteLive!.change());
  await expect(status).toContainText("Updates available");
  await page.evaluate(() => window.__pretableRemoteLive!.disconnect());
  await expect(status).toContainText("Paused · Updates available Reconnecting");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Pause" })).toBeFocused();
  await expect
    .poll(() => inspect(page))
    .toMatchObject({ watches: 2, pulls: 0 });
  await page.evaluate(() => window.__pretableRemoteLive!.gap());
  await expect(status).toHaveText("Refresh required");
  await expect(refresh).toBeFocused();
  expect((await inspect(page)).pulls).toBe(0);
  await page.keyboard.press("Enter");
  await expect
    .poll(() => inspect(page))
    .toMatchObject({ watches: 3, opens: 2 });
  await expect(refresh).toBeFocused();
  await page.evaluate(() => window.__pretableRemoteLive!.deny());
  await expect(status).toHaveText("Access denied");
  await expect(status).toBeFocused();
  await expect(page.getByRole("button")).toHaveCount(0);
  await expect(page.getByText("Store 0 (1000)")).toHaveCount(0);
});

for (const where of ["cell", "outside"]) {
  test(`a gap respects focus on ${where} and denial moves only protected focus`, async ({
    page,
  }) => {
    const { amount, totals } = await open(page);
    const focused = where === "cell" ? amount(2) : page.getByRole("textbox");
    await focused.click();
    await page.evaluate(() => window.__pretableRemoteLive!.gap());
    await expect(page.getByRole("status")).toHaveText("Refresh required");
    await expect(focused).toBeFocused();
    // A fresh session owns the next watch.
    await page.evaluate(() => window.__pretableRemoteLive!.model.refresh());
    await expect.poll(() => inspect(page)).toMatchObject({ watches: 2 });
    await expect(totals).toHaveText(["10000010", "10000050"]);
    const current = where === "cell" ? amount(1) : focused;
    if (where === "cell") await current.click();
    await expect(current).toBeFocused();
    await page.evaluate(() => window.__pretableRemoteLive!.deny());
    const status = page.getByRole("status");
    await expect(status).toHaveText("Access denied");
    await expect(where === "cell" ? status : focused).toBeFocused();
    await expect(page.getByRole("button")).toHaveCount(0);
    await expect(page.locator("[data-pretable-summary-column]")).toHaveCount(0);
  });
}

test("an evicted checked order is reread only on re-expansion", async ({
  page,
}) => {
  const { amount, totals, viewport } = await open(page);
  const checkbox = viewport
    .locator('[aria-rowindex="4"]')
    .getByRole("checkbox");
  const first = page.getByRole("button", { name: "Store 0 (1000)" });
  const second = page.getByRole("button", { name: "Store 1 (1000)" });
  await checkbox.check();
  await first.click();
  await second.click();
  await expect(viewport).toContainText("Order 1000");
  const before = await inspect(page);
  expect(before).toMatchObject({
    payloadEntries: 200,
    reads: 3,
    selectedIds: 1,
  });
  await page.evaluate(() => {
    const { model, change } = window.__pretableRemoteLive!;
    model.liveValues!.pause();
    change(2);
  });
  await expect(page.getByRole("status")).toContainText("Updates available");
  await page.getByRole("textbox").focus();
  await page.evaluate(() =>
    window.__pretableRemoteLive!.model.liveValues!.resume(),
  );
  await expect(totals).toHaveText(["10000015", "10000060"]);
  await expect(page.getByRole("textbox")).toBeFocused();
  expect(await inspect(page)).toMatchObject({
    reads: before.reads,
    selectedIds: 1,
  });
  await second.click();
  await first.click();
  await expect(amount(2)).toHaveText("25");
  await expect(checkbox).toBeChecked();
  expect((await inspect(page)).reads).toBe(before.reads + 1);
});
