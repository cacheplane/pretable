import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { openDocsSearch } from "../../../../lib/docs/search-event";
import { DocsMobileDrawer } from "../DocsMobileDrawer";

const nav = vi.hoisted(() => ({ pathname: "/docs/grid" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }));
afterEach(() => {
  nav.pathname = "/docs/grid";
});

const DRAWER = (
  <DocsMobileDrawer>
    <a href="#docs-page">Docs page</a>
    <p>Section title</p>
  </DocsMobileDrawer>
);

const open = () => {
  const { container } = render(DRAWER);
  const trigger = screen.getByRole("button", { name: /menu/i });
  fireEvent.click(trigger);
  return { container, trigger, dialog: screen.getByRole("dialog") };
};
const isClosed = () => expect(screen.queryByRole("dialog")).toBeNull();

describe("DocsMobileDrawer", () => {
  it("offers the docs sections and the site's links", () => {
    const { dialog } = open();
    expect(within(dialog).getByText("Docs page")).toBeVisible();
    const site = within(dialog).getByRole("navigation", { name: "Site" });
    expect(
      within(site)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["Agents", "Streaming", "Compare", "Bench"]);
    expect(within(dialog).getByRole("link", { name: "GitHub" })).toBeVisible();
  });

  it("moves focus in and keeps Tab inside", () => {
    const { dialog } = open();
    expect(within(dialog).getByRole("button", { name: "Close" })).toHaveFocus();

    const links = within(dialog).getAllByRole("link");
    const last = links.at(-1);
    last?.focus();
    fireEvent.keyDown(document.activeElement!, { key: "Tab" });
    expect(links[0]).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey: true });
    expect(last).toHaveFocus();
  });

  it("makes the page behind inert and stops it scrolling, until it closes", () => {
    const { container } = open();
    expect(container).toHaveProperty("inert", true);
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(container).toHaveProperty("inert", false);
    expect(document.body.style.overflow).toBe("");
  });

  it("closes on Escape and gives focus back to the button", () => {
    const { trigger } = open();
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    fireEvent.keyDown(document, { key: "Escape" });
    isClosed();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("closes when a link is followed, not when other content is pressed", () => {
    const { dialog } = open();
    fireEvent.click(within(dialog).getByText("Section title"));
    expect(dialog).toBeInTheDocument();
    fireEvent.click(within(dialog).getByText("Docs page"));
    isClosed();
  });

  it("closes when the page changes under it, as Back does", () => {
    const { container, rerender } = render(
      <DocsMobileDrawer>a</DocsMobileDrawer>,
    );
    fireEvent.click(screen.getByRole("button", { name: /menu/i }));
    nav.pathname = "/docs/grid/find";
    rerender(<DocsMobileDrawer>b</DocsMobileDrawer>);
    isClosed();
    expect(container).toHaveProperty("inert", false);
    expect(document.body.style.overflow).toBe("");
  });

  it("gives way to search", () => {
    open();
    act(openDocsSearch);
    isClosed();
  });

  it("reports data-hydrated='false' in the server-rendered markup", () => {
    // The SSR contract the e2e `waitForDocsReady` helper waits on: the button
    // paints from this markup with no click handler attached, and says so.
    expect(renderToStaticMarkup(DRAWER)).toContain('data-hydrated="false"');
  });

  it("reports data-hydrated='true' once mounted on the client", () => {
    render(DRAWER);
    expect(screen.getByRole("button", { name: /menu/i })).toHaveAttribute(
      "data-hydrated",
      "true",
    );
  });
});
