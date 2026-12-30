import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const route = vi.hoisted(() => ({
  pathname: "/",
  segment: null as string | null,
}));
vi.mock("next/navigation", () => ({
  usePathname: () => route.pathname,
  useSelectedLayoutSegment: () => route.segment,
}));

import { SITE_CONTENT_ID, SiteChrome } from "../SiteChrome";
import { SiteFooter } from "../SiteFooter";
import { SiteHeader } from "../SiteHeader";
import { isActiveLink } from "../site-links";

beforeEach(() => {
  route.pathname = "/";
  route.segment = null;
});

const openMenu = () => {
  const trigger = screen.getByRole("button", { name: "Open site navigation" });
  trigger.focus();
  fireEvent.click(trigger);
  return {
    trigger,
    dialog: screen.getByRole("dialog", { name: "Site navigation" }),
  };
};

describe("SiteChrome", () => {
  it("frames a page with a skip link, header, content target and footer", () => {
    render(<SiteChrome>page</SiteChrome>);
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByRole("contentinfo")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Skip to content" }),
    ).toHaveAttribute("href", `#${SITE_CONTENT_ID}`);
    expect(document.getElementById(SITE_CONTENT_ID)).toHaveTextContent("page");
  });

  it("leaves fixture pages bare", () => {
    route.segment = "fixtures";
    const { container } = render(<SiteChrome>fixture</SiteChrome>);
    expect(container.innerHTML).toBe("fixture");
  });
});

describe("SiteHeader", () => {
  it("links the wordmark home and the pill to getting started", () => {
    render(<SiteHeader />);
    expect(screen.getByRole("link", { name: "pretable" })).toHaveAttribute(
      "href",
      "/",
    );
    expect(screen.getByRole("link", { name: "Get started" })).toHaveAttribute(
      "href",
      "/docs/getting-started",
    );
  });

  it("marks only the current section", () => {
    route.pathname = "/docs/grid/sorting";
    render(<SiteHeader />);
    const nav = screen.getByRole("navigation", { name: "Site" });
    const current = within(nav)
      .getAllByRole("link")
      .filter((link) => link.hasAttribute("aria-current"));
    expect(current.map((link) => link.textContent)).toEqual(["Docs"]);
  });

  it("marks the current page by weight as well as tint, in both menus", () => {
    route.pathname = "/bench";
    render(<SiteHeader />);
    const check = (nav: HTMLElement) => {
      for (const link of within(nav).getAllByRole("link")) {
        const current = link.textContent === "Bench";
        expect(link.classList.contains("font-semibold")).toBe(current);
        expect(link.classList.contains("text-ink")).toBe(current);
      }
    };
    check(screen.getByRole("navigation", { name: "Site" }));
    const { dialog } = openMenu();
    check(within(dialog).getByRole("navigation", { name: "Site" }));
  });

  it("does not match a path that merely starts with the same letters", () => {
    expect(isActiveLink("/bench", "/benchmarks")).toBe(false);
    expect(isActiveLink("/bench", "/bench")).toBe(true);
    expect(isActiveLink("/docs/getting-started", "/docs/grid")).toBe(true);
    expect(isActiveLink("/bench", null)).toBe(false);
  });

  it("leaves the menu and search to the docs shell on docs routes", () => {
    const { unmount } = render(<SiteHeader />);
    expect(
      screen.getByRole("button", { name: "Open site navigation" }),
    ).toBeInTheDocument();
    unmount();

    route.pathname = "/docs/grid";
    render(<SiteHeader />);
    expect(screen.queryAllByRole("button")).toEqual([]);
  });
});

describe("SiteMenu", () => {
  it("never answers to the docs drawer's name", () => {
    // e2e/helpers.ts opens the docs drawer with { name: /menu/i }.
    render(<SiteHeader />);
    expect(screen.queryByRole("button", { name: /menu/i })).toBeNull();
  });

  it("moves focus in, locks scroll and disables the page behind", () => {
    render(<SiteHeader />);
    const { dialog } = openMenu();
    expect(
      within(dialog).getByRole("button", { name: "Close site navigation" }),
    ).toHaveFocus();
    expect(document.body.style.overflow).toBe("hidden");
    const page = [...document.body.children].find((el) => el !== dialog)!;
    expect((page as HTMLElement).inert).toBe(true);
  });

  it("wraps Tab in both directions", () => {
    render(<SiteHeader />);
    const { dialog } = openMenu();
    const items = [...dialog.querySelectorAll<HTMLElement>("a[href], button")];
    items.at(-1)!.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(items[0]).toHaveFocus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(items.at(-1)).toHaveFocus();
  });

  it("closes on Escape, restoring focus, scroll and the page", () => {
    render(<SiteHeader />);
    const { trigger, dialog } = openMenu();
    const page = [...document.body.children].find((el) => el !== dialog)!;
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();
    expect(document.body.style.overflow).toBe("");
    expect((page as HTMLElement).inert).toBe(false);
  });

  it("closes when Back changes the page, and stays closed on return", () => {
    route.pathname = "/compare";
    const { rerender } = render(<SiteHeader />);
    const { dialog } = openMenu();
    const page = [...document.body.children].find((el) => el !== dialog)!;

    route.pathname = "/bench";
    rerender(<SiteHeader />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body.style.overflow).toBe("");
    expect((page as HTMLElement).inert).toBe(false);

    route.pathname = "/compare";
    rerender(<SiteHeader />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("leaves Escape to an input method that is composing", () => {
    render(<SiteHeader />);
    openMenu();
    fireEvent.keyDown(document, { key: "Escape", isComposing: true });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes when a link is followed", () => {
    render(<SiteHeader />);
    const { dialog } = openMenu();
    const link = within(dialog).getByRole("link", { name: "Bench" });
    link.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(link);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("SiteFooter", () => {
  it("links the family and the license", () => {
    render(<SiteFooter />);
    for (const [name, href] of [
      [
        "MIT licensed",
        "https://github.com/cacheplane/pretable/blob/main/LICENSE",
      ],
      ["threadplane", "https://threadplane.ai"],
      ["b4.run", "https://b4.run"],
      ["hashbrown", "https://hashbrown.dev"],
    ]) {
      expect(screen.getByRole("link", { name })).toHaveAttribute("href", href);
    }
    expect(screen.getByText("The data grid for agents.")).toBeInTheDocument();
  });

  it("carries no credit line", () => {
    const { container } = render(<SiteFooter />);
    expect(container.textContent).not.toMatch(/Built (by|in)/);
  });

  it("draws the ridgeline as decoration, without a hard-coded colour", () => {
    const { container } = render(<SiteFooter />);
    const ridge = container.querySelector("footer > svg")!;
    expect(ridge).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByRole("img")).toBeNull();
    expect(ridge.outerHTML).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });
});
