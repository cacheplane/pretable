import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const route = vi.hoisted(() => ({ pathname: "/docs/grid/filtering" }));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname }));

import { DocsArticle, DocsShell } from "../DocsShell";

beforeEach(() => {
  route.pathname = "/docs/grid/filtering";
});

const toolbar = (container: HTMLElement) => {
  const el = container.querySelector<HTMLElement>("[data-docs-toolbar]");
  if (!el) throw new Error("No docs toolbar");
  return el;
};

describe("DocsShell", () => {
  it("renders the sidebar and the page", () => {
    render(
      <DocsShell sidebar={<div>SIDEBAR</div>}>
        <div>MAIN</div>
      </DocsShell>,
    );
    expect(screen.getByText("SIDEBAR")).toBeInTheDocument();
    expect(screen.getByText("MAIN")).toBeInTheDocument();
  });

  it("puts the menu, the current page and search in one toolbar", () => {
    const { container } = render(<DocsShell sidebar={null}>x</DocsShell>);
    const bar = toolbar(container);
    expect(within(bar).getByRole("button", { name: "Menu" })).toBeVisible();
    expect(bar).toHaveTextContent("Grid / Filtering");
    expect(
      within(bar).getByRole("button", { name: "Search docs" }),
    ).toBeVisible();
  });

  it("names no page in the toolbar for a path outside the nav", () => {
    route.pathname = "/docs/nowhere";
    const { container } = render(<DocsShell sidebar={null}>x</DocsShell>);
    expect(toolbar(container).querySelector("p")).toBeEmptyDOMElement();
  });
});

describe("DocsArticle", () => {
  it("renders the page in main, beside its table of contents", () => {
    render(
      <DocsArticle toc={<div>TOC</div>}>
        <p>BODY</p>
      </DocsArticle>,
    );
    expect(screen.getByRole("main")).toHaveTextContent("BODY");
    expect(screen.getByRole("main")).not.toHaveTextContent("TOC");
    expect(screen.getByText("TOC")).toBeInTheDocument();
  });
});
