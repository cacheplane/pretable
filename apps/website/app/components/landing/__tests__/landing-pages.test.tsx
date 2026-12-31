import { existsSync } from "node:fs";
import { join } from "node:path";

import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { LANDING_PAGE_DESCRIPTORS } from "../../../../lib/seo/landing";
import { routes } from "../../../../lib/seo/routes";
import AgentsPage from "../../../agents/page";
import { AUGUST_SCROLL_FILE, readRepoJson } from "../../../bench/data";
import BenchPage from "../../../bench/page";
import { metadata as brandMetadata } from "../../../brand/page";
import ComparePage from "../../../compare/page";
import NotFound, { metadata as notFoundMetadata } from "../../../not-found";
import StreamingPage from "../../../streaming/page";
import { AGENT_PROMPT } from "../../home/agent-prompt";
import { Measured } from "../../home/Measured";

afterEach(cleanup);

const PAGES: Record<string, () => ReactElement | Promise<ReactElement>> = {
  "/agents": AgentsPage,
  "/streaming": StreamingPage,
  "/compare": ComparePage,
  "/bench": BenchPage,
  "not found": NotFound,
};

const ROUTES = new Set(routes.map(({ path }) => path));

/** True when a site address is a route, a docs page as Markdown, or a file. */
function resolves(href: string): boolean {
  const path = href.split("#")[0]!;
  return (
    path === "" ||
    ROUTES.has(path) ||
    ROUTES.has(path.replace(/\.md$/, "")) ||
    existsSync(join(process.cwd(), "app", path, "route.ts"))
  );
}

describe.each(Object.entries(PAGES))("%s", (_, Page) => {
  it("has one h1, no skipped heading level and links that resolve", async () => {
    const { container } = render(await Page());

    const levels = [...container.querySelectorAll("h1,h2,h3,h4")].map((node) =>
      Number(node.tagName[1]),
    );
    expect(levels.filter((level) => level === 1)).toHaveLength(1);
    expect(levels[0]).toBe(1);
    levels.reduce((previous, level) => {
      expect(level - previous).toBeLessThanOrEqual(1);
      return level;
    });

    const internal = [...container.querySelectorAll("a[href]")]
      .map((link) => link.getAttribute("href")!)
      .filter((href) => /^[/#]/.test(href));
    expect(internal.length).toBeGreaterThan(0);
    expect(internal.filter((href) => !resolves(href))).toEqual([]);

    for (const href of internal.filter((link) => link.startsWith("#"))) {
      expect(container.querySelector(href), href).not.toBeNull();
    }
  });

  it("keeps to the copy rules", async () => {
    const { container } = render(await Page());
    // Code and the demo rows are data, so only running text counts.
    container
      .querySelectorAll("pre,script,[data-demo-stage]")
      .forEach((node) => node.remove());
    expect(container.textContent).not.toMatch(
      /\u2014|!|\b(unlock|empower|cutting-edge|seamless|leverage|revolutionize|next-gen|AI-powered|supercharge|fastest)\b/i,
    );
  });
});

it("links between /compare and /bench land on real sections", async () => {
  const compare = render(ComparePage());
  const anchors = [
    ...compare.container.querySelectorAll('a[href^="/bench#"]'),
  ].map((link) => link.getAttribute("href")!.replace("/bench", ""));
  compare.unmount();
  const streaming = render(await StreamingPage());
  anchors.push(
    ...[...streaming.container.querySelectorAll('a[href^="/bench#"]')].map(
      (link) => link.getAttribute("href")!.replace("/bench", ""),
    ),
  );
  streaming.unmount();

  const bench = render(<BenchPage />);
  expect(anchors.length).toBeGreaterThan(1);
  for (const anchor of anchors) {
    expect(bench.container.querySelector(anchor), anchor).not.toBeNull();
  }
});

it("shows and copies the same setup prompt, whose links resolve", async () => {
  const { container } = render(await AgentsPage());
  expect(container.textContent).toContain("Before writing code, ask me:");
  const links = AGENT_PROMPT.match(/https:\/\/pretable\.ai\/\S+/g) ?? [];
  expect(links.length).toBeGreaterThan(1);
  for (const link of links) {
    expect(resolves(new URL(link).pathname), link).toBe(true);
  }
});

it("says wherever the August results show that MUI X scrolled 100 rows", () => {
  for (const Page of [ComparePage, BenchPage]) {
    const { unmount } = render(<Page />);
    const results = screen
      .getByRole("table", { name: "August 2026 results for four grids" })
      .closest("figure")!;
    expect(results.textContent).toContain("MUI X Community scrolled 100 rows");
    unmount();
  }
});

it("names the versions wherever the August results show", () => {
  const { adapters } = readRepoJson<{
    adapterVersions: { adapters: Record<string, Record<string, string>> };
  }>(AUGUST_SCROLL_FILE).adapterVersions;
  const versions = [
    `pretable ${adapters.pretable!["@pretable/react"]}`,
    `AG Grid ${adapters["ag-grid"]!["ag-grid-community"]}`,
    `MUI X ${adapters.mui!["@mui/x-data-grid"]}`,
    `TanStack Table ${adapters.tanstack!["@tanstack/react-table"]}`,
  ];
  for (const Page of [ComparePage, BenchPage, Measured]) {
    const { unmount } = render(<Page />);
    const table = screen.getByRole("table", {
      name: "August 2026 results for four grids",
    });
    // The home page has no caption, so there they are in the section's lede.
    const beside = table.closest("figure")!.querySelector("figcaption");
    const text = (beside ?? table.closest("section")!).textContent;
    for (const version of versions) expect(text).toContain(version);
    unmount();
  }
});

it("does not pass the 404 off as the home page", () => {
  expect(notFoundMetadata.alternates?.canonical).toBeNull();
  expect(notFoundMetadata.openGraph).not.toHaveProperty("url");
  expect(notFoundMetadata.openGraph?.title).toBe(notFoundMetadata.title);
  expect(notFoundMetadata.twitter?.title).toBe(notFoundMetadata.title);
});

it("fills every cell of the /compare feature table", () => {
  render(<ComparePage />);
  const table = screen.getByRole("table", { name: "Features of four grids" });
  const rows = within(table).getAllByRole("row").slice(1);
  expect(rows.length).toBeGreaterThan(5);
  for (const row of rows) {
    const cells = within(row).getAllByRole("cell");
    expect(cells).toHaveLength(4);
    for (const cell of cells) expect(cell.textContent).not.toBe("");
  }
});

it("dates the /compare feature table and states the free editions' limits", () => {
  render(<ComparePage />);
  const table = screen.getByRole("table", { name: "Features of four grids" });
  expect(
    table.closest("figure")!.querySelector("figcaption"),
  ).toHaveTextContent(
    "AG Grid 37, MUI X Data Grid 9 and TanStack Table 9, December 2026.",
  );
  const cells = (heading: string) =>
    within(within(table).getByRole("row", { name: new RegExp(`^${heading}`) }))
      .getAllByRole("cell")
      .map((cell) => cell.textContent);

  const [, agDrawing, muiDrawing] = cells("Drawing only what is visible");
  expect(agDrawing).toContain(
    "Columns that set the row height are always drawn",
  );
  expect(muiDrawing).toContain("up to 100 rows to a page");

  const paid = /Paid plan|Pro plan/;
  const paidIn = (heading: string) =>
    cells(heading).map((cell) => paid.test(cell!));
  // Columns: pretable, AG Grid, MUI X, TanStack.
  expect(paidIn("Sorting and filtering")).toEqual([false, false, true, false]);
  expect(paidIn("Pinned columns")).toEqual([false, false, true, false]);
  expect(paidIn("Row grouping and totals")).toEqual([false, true, true, false]);
});

it("keeps the brand descriptor in step with the brand page", () => {
  const brand = LANDING_PAGE_DESCRIPTORS.find(
    ({ canonicalPath }) => canonicalPath === "/brand",
  )!;
  expect(brandMetadata.title).toBe(brand.title);
  expect(brandMetadata.description).toBe(brand.description);
});
