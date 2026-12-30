import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { OPEN_DOCS_SEARCH_EVENT } from "../../../../lib/docs/search-event";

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

  it("does not match a path that merely starts with the same letters", () => {
    expect(isActiveLink("/bench", "/benchmarks")).toBe(false);
    expect(isActiveLink("/bench", "/bench")).toBe(true);
    expect(isActiveLink("/docs/getting-started", "/docs/grid")).toBe(true);
    expect(isActiveLink("/bench", null)).toBe(false);
  });

  it("offers docs search on docs routes only", () => {
    const onOpen = vi.fn();
    window.addEventListener(OPEN_DOCS_SEARCH_EVENT, onOpen);
    const { unmount } = render(<SiteHeader />);
    expect(screen.queryByRole("button", { name: /search/i })).toBeNull();
    unmount();

    route.pathname = "/docs/grid";
    render(<SiteHeader />);
    fireEvent.click(screen.getByRole("button", { name: "Search docs" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    window.removeEventListener(OPEN_DOCS_SEARCH_EVENT, onOpen);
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
  it("credits the studio and links the family", () => {
    render(<SiteFooter />);
    for (const [name, href] of [
      ["Built by LiveLoveApp · Brian Love", "https://liveloveapp.com"],
      ["threadplane", "https://threadplane.ai"],
      ["b4.run", "https://b4.run"],
      ["hashbrown", "https://hashbrown.dev"],
    ]) {
      expect(screen.getByRole("link", { name })).toHaveAttribute("href", href);
    }
    expect(screen.getByText("The data grid for agents.")).toBeInTheDocument();
  });

  it("keeps the exact Bend line the smoke suite looks for", () => {
    render(<SiteFooter />);
    expect(screen.getByText("Built in Bend, OR.")).toBeInTheDocument();
  });

  it("draws the ridgeline without a hard-coded colour", () => {
    render(<SiteFooter />);
    const ridge = screen.getByRole("img", { name: /cascade range/i });
    expect(ridge.outerHTML).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });
});
