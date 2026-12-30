import { readFileSync } from "node:fs";
import { join } from "node:path";

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { docsNav } from "../app/docs/_nav";
import { ADAPTER_LABEL, loadAugustBench } from "../app/bench/data";
import { LEDE, TAGLINE } from "../lib/positioning";

// An async Server Component: the client renderer cannot resolve it in a tree,
// so it stands in here and is awaited on its own below.
vi.mock("../app/components/home/InYourCodebase", async (original) => ({
  ...(await original<object>()),
  InYourCodebase: () => (
    <section aria-labelledby="codebase-title">
      <h2 id="codebase-title">In your codebase</h2>
    </section>
  ),
}));

import HomePage from "../app/page";

afterEach(cleanup);

describe("home page", () => {
  beforeEach(() => {
    render(<HomePage />);
  });

  it("leads with the positioning line, the lede and one way in", () => {
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      TAGLINE,
    );
    const hero = screen.getByRole("region", { name: TAGLINE });
    expect(within(hero).getByText(LEDE)).toBeInTheDocument();
    expect(
      within(hero).getByRole("link", { name: "Get started" }),
    ).toHaveAttribute("href", "/docs/getting-started");
    expect(
      within(hero).getByRole("button", { name: "Copy agent prompt" }),
    ).toBeInTheDocument();
    expect(
      within(hero).getByText(/synthetic.*not\s+investment advice/),
    ).toBeInTheDocument();
  });

  it("runs its sections in order", () => {
    expect(
      screen
        .getAllByRole("heading", { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual([
      "What agents do to a table",
      "Layout by math.",
      "Agents can read it too.",
      "In your codebase",
      "Measured, with caveats.",
      "Everything a grid needs",
      "Questions",
      "Give your agent a table",
    ]);
  });

  it("never skips a heading level", () => {
    const levels = screen
      .getAllByRole("heading")
      .map((heading) => Number(heading.tagName.slice(1)));
    levels.forEach((level, index) => {
      expect(level).toBeLessThanOrEqual((levels[index - 1] ?? 0) + 1);
    });
  });

  it("keeps the anchors older links point at", () => {
    for (const id of ["scale", "column-layout", "rejected-writes"]) {
      expect(document.getElementById(id)).not.toBeNull();
    }
  });

  it("links only to docs pages that exist", () => {
    const pages = new Set(
      docsNav.flatMap((group) => group.items.map((item) => item.href)),
    );
    const links = screen
      .getAllByRole("link")
      .map((link) => link.getAttribute("href") ?? "")
      .filter((href) => href.startsWith("/docs"));
    expect(links.length).toBeGreaterThan(15);
    for (const href of links) {
      expect(pages).toContain(href.split("#")[0]);
    }
  });

  it("prints the committed benchmark numbers", () => {
    const table = screen.getByRole("table");
    const rows = within(table).getAllByRole("row").slice(1);
    const bench = loadAugustBench();
    expect(rows).toHaveLength(bench.length);
    bench.forEach(({ adapter, rowHeightErrorPx, domNodes }, index) => {
      expect(rows[index]).toHaveTextContent(ADAPTER_LABEL[adapter]);
      expect(rows[index]).toHaveTextContent(`${rowHeightErrorPx} px`);
      expect(rows[index]).toHaveTextContent(domNodes.toLocaleString("en-US"));
    });
  });
});

describe("In your codebase", () => {
  it("shows the source of the very example it runs", async () => {
    const { InYourCodebase } = await vi.importActual<
      typeof import("../app/components/home/InYourCodebase")
    >("../app/components/home/InYourCodebase");
    const { CodeBlock } = await import("../app/components/CodeBlock");
    const source = readFileSync(
      join(process.cwd(), "content/examples/first-grid/demo.tsx"),
      "utf8",
    );
    const { container } = render(await CodeBlock({ code: source }));
    expect(container.querySelector("pre")?.textContent).toBe(source.trimEnd());

    const section = JSON.stringify(await InYourCodebase());
    expect(section).toContain('ariaLabel=\\"Team roster\\"');
  });
});
