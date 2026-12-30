import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { docsNav } from "../../../app/docs/_nav";
import { slugToContentPath } from "../../docs/paths";
import { routes } from "../routes";

const REPOSITORY_ROOT = path.resolve(__dirname, "../../../../..");
const BENCH_DIR = "apps/website/app/bench";
const DOCS_ROOT = path.join(__dirname, "../../../content/docs");

describe("SEO route registry", () => {
  it("contains the canonical route set in navigation order", () => {
    const paths = routes.map((route) => route.path);
    expect(paths).toHaveLength(61);
    expect(paths).toContain("/docs/grid/find");
    expect(paths).toContain("/docs/grid/quick-filter");
    expect(paths).toContain("/docs/grid/excel-export");
    expect(paths).toContain("/docs/server-data/remote");
    expect(paths).toContain("/docs/server-data/remote-grouped");
    expect(paths).toContain("/docs/grid/undo-redo");
    expect(paths).toEqual([
      "/",
      "/agents",
      "/streaming",
      "/compare",
      "/bench",
      "/brand",
      ...docsNav.flatMap((section) => section.items.map((item) => item.href)),
    ]);
    expect(new Set(paths).size).toBe(routes.length);
    expect(routes.some((route) => route.path === "/docs")).toBe(false);
    expect(routes.every((route) => route.sources.length > 0)).toBe(true);
  });

  it("dates each page by files that exist", () => {
    for (const { path: routePath, sources } of routes) {
      for (const source of sources) {
        expect(
          fs.existsSync(path.join(REPOSITORY_ROOT, source)),
          `${routePath}: ${source}`,
        ).toBe(true);
      }
    }
  });

  it("dates the home and bench pages by their own content", () => {
    const home = routes.find((route) => route.path === "/");
    expect(home?.kind).toBe("home");
    expect(home?.sources).toContain("apps/website/app/page.tsx");
    expect(home?.sources).toContain("apps/website/lib/positioning.ts");

    // Every result file /bench reads, so a new measurement moves its date.
    const benchCode = ["page.tsx", "data.ts"]
      .map((file) =>
        fs.readFileSync(path.join(REPOSITORY_ROOT, BENCH_DIR, file), "utf8"),
      )
      .join();
    const files = new Set(
      benchCode.match(/status\/milestones\/[\w.-]+\.json/g),
    );
    const bench = routes.find((route) => route.path === "/bench");
    expect(files.size).toBeGreaterThan(5);
    expect([...files].filter((file) => !bench?.sources.includes(file))).toEqual(
      [],
    );
  });

  it("maps every docs route to an existing MDX page", () => {
    for (const section of docsNav) {
      for (const item of section.items) {
        const slug = item.href.replace(/^\/docs\/?/, "").split("/");
        const contentPath = slugToContentPath(slug.filter(Boolean));
        const route = routes.find(
          ({ path: routePath }) => routePath === item.href,
        );

        expect(route?.kind).toBe("docs");
        expect(route?.sources).toEqual([
          `apps/website/content/docs/${contentPath}`,
        ]);

        expect(
          fs.existsSync(path.join(DOCS_ROOT, contentPath)),
          `${item.href} should resolve to ${contentPath}`,
        ).toBe(true);
      }
    }
  });
});
