import { expect, test } from "@playwright/test";

import { LANDING_PAGE_DESCRIPTORS } from "../lib/seo/landing";

/** Addresses whose hero holds a live grid. */
const WITH_DEMO = ["/agents", "/streaming", "/compare"];

const WIDTHS = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
];

for (const { canonicalPath, title, description } of LANDING_PAGE_DESCRIPTORS) {
  test(`${canonicalPath} has its own heading and metadata`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });

    const response = await page.goto(canonicalPath);
    expect(response?.status()).toBe(200);
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page).toHaveTitle(title);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      "content",
      description,
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      `https://pretable.ai${canonicalPath}`,
    );

    if (WITH_DEMO.includes(canonicalPath)) {
      const stage = page.locator("[data-demo-stage]").first();
      await stage.scrollIntoViewIfNeeded();
      await expect(
        stage.locator("[data-pretable-row]").first(),
      ).toBeInViewport();
    }
    expect(errors).toEqual([]);
  });

  for (const viewport of WIDTHS) {
    test(`${canonicalPath} fits ${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(canonicalPath);
      const [content, visible] = await page.evaluate(() => [
        document.documentElement.scrollWidth,
        document.documentElement.clientWidth,
      ]);
      expect(content).toBeLessThanOrEqual(visible!);
    });
  }
}

test("/agents refuses a bad batch and recovers", async ({ page }) => {
  await page.goto("/agents");
  const status = page.getByTestId("agent-writes-status");
  const rows = page.locator("[data-demo-stage] [data-pretable-row]");
  await expect(rows).toHaveCount(5);

  // The first click can land before hydration, so retry until it takes.
  await expect(async () => {
    await page.getByRole("button", { name: "Send a bad batch" }).click();
    await expect(status).toContainText("duplicate-row-id", { timeout: 1000 });
  }).toPass();
  await expect(rows).toHaveCount(5);

  await page.getByRole("button", { name: "Fix the batch" }).click();
  await expect(status).not.toContainText("rejected");
});

test("/streaming keeps the chosen cell while text arrives", async ({
  page,
}) => {
  await page.goto("/streaming");
  const stage = page.locator("[data-demo-stage]");
  await stage.scrollIntoViewIfNeeded();
  await expect(page.getByTestId("stream-counts")).toContainText("grid updates");
  await expect(page.getByRole("button", { name: "Stream again" })).toBeVisible({
    timeout: 20_000,
  });

  await expect(stage.locator("[data-pretable-row]")).toHaveCount(6);
  const selected = stage.locator(
    '[data-pretable-cell][aria-selected="true"], [data-pretable-cell][data-selected="true"]',
  );
  await expect(selected).toHaveText("Checkout traces");

  // Many events reach the grid in fewer updates.
  const counts = await page.getByTestId("stream-counts").textContent();
  const [events, updates] = counts!
    .replaceAll(",", "")
    .match(/\d+/g)!
    .map(Number);
  expect(events).toBeGreaterThan(updates!);
});

test("an unknown address says so and links home", async ({ page }) => {
  const response = await page.goto("/no-such-page");
  expect(response?.status()).toBe(404);
  await expect(page.locator("h1")).toHaveText("Page not found");
  await expect(
    page.getByRole("link", { name: "Go to the home page" }),
  ).toHaveAttribute("href", "/");
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
    "content",
    /noindex/,
  );
});

test("reduced motion applies a new column width at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/streaming");
  const cell = page.locator("[data-demo-stage] [data-pretable-cell]").first();
  await expect(cell).toBeVisible();
  // A grid sets a column's width and measures its rows in the same task. If the
  // width lags, it keeps heights for text wrapped at the old one.
  const drawn = await cell.evaluate((node: HTMLElement) => {
    node.getBoundingClientRect();
    node.style.width = "300px";
    return node.getBoundingClientRect().width;
  });
  expect(drawn).toBe(300);
});

for (const [path, count] of [
  ["/agents", 5],
  ["/streaming", 6],
] as const) {
  test(`${path} shows its finished rows, tightly set, without motion`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(path);
    const stage = page.locator("[data-demo-stage]");
    await stage.scrollIntoViewIfNeeded();
    const rows = stage.locator("[data-pretable-row]");
    await expect(rows).toHaveCount(count);
    // The stage is sized to the finished rows, so nothing is left to scroll to.
    // Polled, because the grid measures the rows just after it draws them.
    await expect
      .poll(() =>
        stage
          .locator("[data-pretable-scroll-viewport]")
          .evaluate((node) => node.scrollHeight - node.clientHeight),
      )
      .toBe(0);
    // The first row's text fits one line at this width.
    await expect
      .poll(async () => (await rows.first().boundingBox())?.height)
      .toBeLessThan(60);
  });
}

for (const [path, width] of [
  ["/agents", 390],
  ["/brand", 320],
] as const) {
  test(`${path} survives WCAG text spacing at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(path);
    await page.addStyleTag({
      content:
        "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important }",
    });
    const overflow = (selector: string) =>
      page
        .locator(selector)
        .last()
        .evaluate((node) => node.scrollWidth - node.clientWidth);
    expect(await overflow("html")).toBe(0);
    expect(
      await overflow('div:has(> button[aria-label="Copy install command"])'),
    ).toBe(0);
    expect(
      await overflow(
        'div:has(> button[aria-label="Copy install command"]) code',
      ),
    ).toBe(0);
  });
}

for (const path of ["/", "/bench", "/compare"]) {
  for (const width of [1280, 375]) {
    test(`${path} keeps each best value's tint inside its table at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(path);
      await expect(page.locator("table [data-best]").first()).toBeVisible();
      const { outside, columns } = await page.evaluate(() => {
        const outside: string[] = [];
        // Where the text of each measured column ends, by table and column.
        const columns: Record<string, number[]> = {};
        for (const table of document.querySelectorAll(
          "table:has([data-best])",
        )) {
          const edge = table.getBoundingClientRect();
          for (const cell of table.querySelectorAll<HTMLElement>("td")) {
            const best = cell.querySelector("[data-best]");
            if (best) {
              const tint = best.getBoundingClientRect();
              if (tint.left < edge.left || tint.right > edge.right + 0.5) {
                outside.push(`${cell.dataset.label}: ${best.textContent}`);
              }
            }
            if (getComputedStyle(cell).textAlign !== "right") continue;
            const text = document.createRange();
            text.selectNodeContents(best ?? cell.firstElementChild!);
            (columns[`${table.ariaLabel}, ${cell.dataset.label}`] ??= []).push(
              Math.max(
                ...Array.from(text.getClientRects(), ({ right }) => right),
              ),
            );
          }
        }
        return { outside, columns };
      });
      expect(outside).toEqual([]);
      // Marked and unmarked values still line up.
      expect(Object.keys(columns).length).toBeGreaterThan(3);
      for (const [column, ends] of Object.entries(columns)) {
        expect(Math.max(...ends) - Math.min(...ends), column).toBeLessThan(1);
      }
    });
  }
}
