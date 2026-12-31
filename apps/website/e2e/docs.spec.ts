import { expect, test } from "@playwright/test";

import { openDocsMenu, openDocsSearch, waitForDocsReady } from "./helpers";

test("docs page renders sidebar with active state", async ({ page }) => {
  await page.goto("/docs/grid/pretable-component", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Pretable",
  );
  // Sidebar nav scopes the aria-current locator so we don't pick up other
  // page elements (e.g. the mobile drawer also rendering a current link).
  const active = page.locator(
    'nav[aria-label="Docs sections"] a[aria-current="page"]',
  );
  await expect(active).toHaveCount(1);
  await expect(active).toHaveAttribute("href", "/docs/grid/pretable-component");
});

test("number formatting page renders its active nav entry", async ({
  page,
}) => {
  await page.goto("/docs/grid/number-formatting", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Number formatting",
  );
  const active = page.locator(
    'nav[aria-label="Docs sections"] a[aria-current="page"]',
  );
  await expect(active).toHaveCount(1);
  await expect(active).toHaveAttribute("href", "/docs/grid/number-formatting");
});

test("date formatting page renders the canonical public contract", async ({
  page,
}) => {
  await page.goto("/docs/grid/date-formatting", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Date formatting",
  );
  await expect(
    page.getByText("YYYY-MM-DD | null", { exact: true }).first(),
  ).toBeVisible();
  await expect(
    page.getByText("PretableDateFormatOptions", { exact: true }).first(),
  ).toBeVisible();
  await expect(
    page.getByText("isValidDateValue", { exact: true }).first(),
  ).toBeVisible();
  const active = page.locator(
    'nav[aria-label="Docs sections"] a[aria-current="page"]',
  );
  await expect(active).toHaveCount(1);
  await expect(active).toHaveAttribute("href", "/docs/grid/date-formatting");
});

test("row grouping page renders its nav entry and live example", async ({
  page,
}) => {
  await page.goto("/docs/grid/grouping", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Row grouping",
  );
  const active = page.locator(
    'nav[aria-label="Docs sections"] a[aria-current="page"]',
  );
  await expect(active).toHaveCount(1);
  await expect(active).toHaveAttribute("href", "/docs/grid/grouping");

  // The <Example> island is a client component; the grid inside it only exists
  // once that has hydrated and mounted, so this asserts the whole path.
  const grid = page.getByRole("treegrid", {
    name: "Positions grouped by desk",
  });
  await expect(grid).toBeVisible();
  await expect(
    page.getByRole("listbox", { name: "Grouping levels" }),
  ).toBeVisible();
  await expect(page.locator("[data-pretable-group-row]").first()).toBeVisible();
});

test("Copy as Markdown button is visible", async ({ page }) => {
  await page.goto("/docs/grid/pretable-component", {
    waitUntil: "domcontentloaded",
  });
  await expect(
    page.getByRole("button", { name: /copy as markdown/i }),
  ).toBeVisible();
});

test("keyboard shortcut opens search palette and focuses input", async ({
  page,
}) => {
  await page.goto("/docs");
  const dialog = await openDocsSearch(page);
  // Scoped to the palette: a bare page-level `combobox` role is a strict-mode
  // hazard now that the kit's select-only picker reports that role too.
  await expect(dialog.getByRole("combobox")).toBeFocused();
});

test("/docs/<slug>.md returns markdown content", async ({ request }) => {
  const r = await request.get("/docs/grid/pretable-component.md");
  expect(r.status()).toBe(200);
  expect(r.headers()["content-type"]).toMatch(/text\/markdown/);
  expect(await r.text()).toMatch(/^# /);
});

test("/llms.txt and /llms-full.txt return content", async ({ request }) => {
  const a = await request.get("/llms.txt");
  expect(a.status()).toBe(200);
  expect(await a.text()).toMatch(/^# pretable docs/);
  const b = await request.get("/llms-full.txt");
  expect(b.status()).toBe(200);
  expect((await b.text()).length).toBeGreaterThan(500);
});

test("HTTP Link rel=llms-txt header on /docs/*", async ({ request }) => {
  const r = await request.get("/docs/grid", { maxRedirects: 0 });
  const link = r.headers()["link"] ?? "";
  expect(link).toMatch(/<\/llms\.txt>;\s*rel="llms-txt"/);
});

test("the sidebar's search button opens the palette, and a result opens its page", async ({
  page,
}) => {
  await page.goto("/docs/grid", { waitUntil: "domcontentloaded" });
  await waitForDocsReady(page);
  await page
    .getByRole("complementary")
    .getByRole("button", { name: "Search docs" })
    .click();
  const field = page.getByRole("dialog").getByRole("combobox");
  await expect(field).toBeFocused();
  await field.fill("clipboard");
  await expect(
    page.getByRole("option", { name: /^Clipboard/, selected: true }),
  ).toBeVisible();
  await field.press("Enter");
  await expect(page).toHaveURL(/\/docs\/grid\/clipboard$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the breadcrumb links to the section", async ({ page }) => {
  await page.goto("/docs/grid/filtering", { waitUntil: "domcontentloaded" });
  const breadcrumb = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(breadcrumb.locator('[aria-current="page"]')).toHaveText(
    "Filtering",
  );
  await expect(breadcrumb.getByRole("link", { name: "Grid" })).toHaveAttribute(
    "href",
    "/docs/grid",
  );
});

test("the table of contents marks the section a link jumps to, below the header", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/docs/grid/filtering", { waitUntil: "domcontentloaded" });
  await waitForDocsReady(page);
  const toc = page.getByRole("navigation", { name: "On this page" });
  // The second one, which is far enough down for the page to have to move.
  const link = toc.getByRole("link").nth(1);
  const slug = (await link.getAttribute("href"))!.slice(1);
  await link.click();
  await expect(link).toHaveAttribute("aria-current", "location");
  await expect(toc.locator("[aria-current]")).toHaveCount(1);

  const headerBottom = await page
    .getByRole("banner")
    .evaluate((el) => el.getBoundingClientRect().bottom);
  const headingTop = () =>
    page.evaluate(
      (id) => document.getElementById(id)!.getBoundingClientRect().top,
      slug,
    );
  await expect.poll(headingTop).toBeGreaterThanOrEqual(headerBottom);
  await expect.poll(headingTop).toBeLessThan(headerBottom + 60);
});

test("mobile menu drawer opens on small viewport", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/docs", { waitUntil: "domcontentloaded" });
  const dialog = await openDocsMenu(page);

  // It is the only menu, so it carries the site's links too.
  await expect(
    dialog.getByRole("navigation", { name: "Docs sections" }),
  ).toBeVisible();
  await expect(
    dialog
      .getByRole("navigation", { name: "Site" })
      .getByRole("link", { name: "Bench" }),
  ).toBeInViewport();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Menu" })).toBeFocused();
});

test("phones get one menu and a visible search button", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/docs/grid", { waitUntil: "domcontentloaded" });
  await waitForDocsReady(page);
  await expect(page.getByRole("button", { name: "Menu" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open site navigation" }),
  ).toBeHidden();
  await page.getByRole("button", { name: "Search docs" }).click();
  await expect(page.getByRole("dialog").getByRole("combobox")).toBeFocused();
});

for (const path of [
  "grid/api-reference",
  "headless/api-reference",
  "streaming/api-reference",
  "grid/components",
]) {
  test(`${path} sets every reference table the same way`, async ({ page }) => {
    await page.goto(`/docs/${path}`, { waitUntil: "domcontentloaded" });
    const tables = page.locator(".docs-table-reference");
    await expect(tables.first()).toBeVisible();
    const columns = await tables.evaluateAll((nodes) =>
      nodes.map((node) => {
        const left = node.getBoundingClientRect().left;
        const starts = (parts: string) => [
          ...new Set(
            Array.from(node.querySelectorAll(parts), (cell) =>
              Math.round(cell.getBoundingClientRect().left - left),
            ),
          ),
        ];
        return {
          name: starts('[data-part="name"], [data-part="meta"]'),
          rest: starts('[data-part="type"], [data-part="description"]'),
        };
      }),
    );
    for (const column of columns) {
      expect(column).toEqual({ name: [0], rest: [280] });
    }
  });
}
