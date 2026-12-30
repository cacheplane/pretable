import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { docsNav } from "../../../docs/_nav";

vi.mock("next/navigation", () => ({
  usePathname: () => "/docs/grid/pretable-component",
}));

import { DocsSidebar } from "../DocsSidebar";

describe("DocsSidebar", () => {
  it("renders every _nav.ts group as a labelled list with all its links", () => {
    render(<DocsSidebar />);
    for (const { title, items } of docsNav) {
      const list = screen.getByRole("list", { name: title });
      expect(
        within(list)
          .getAllByRole("link")
          .map((link) => link.getAttribute("href")),
      ).toEqual(items.map(({ href }) => href));
    }
  });
  it("marks active link with aria-current=page", () => {
    render(<DocsSidebar />);
    expect(
      screen.getByRole("link", { name: /<Pretable> component/i }),
    ).toHaveAttribute("aria-current", "page");
    expect(document.querySelectorAll("[aria-current]")).toHaveLength(1);
  });
  it("scrolls its own scroller, not the page, to a link out of view", () => {
    const rect = vi
      .spyOn(Element.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: Element) {
        return this.hasAttribute("data-docs-scroller")
          ? new DOMRect(0, 100, 264, 400)
          : new DOMRect(0, 900, 200, 36);
      });
    const { container } = render(
      <div data-docs-scroller="">
        <DocsSidebar />
      </div>,
    );
    // The link's middle is at 918 and the scroller's is at 300.
    expect(container.firstElementChild?.scrollTop).toBe(618);
    rect.mockRestore();
  });
  it("does not mark sibling group entries as active", () => {
    render(<DocsSidebar />);
    const apiRefs = screen.getAllByRole("link", { name: /API reference/i });
    apiRefs.forEach((el) => {
      expect(el).not.toHaveAttribute("aria-current", "page");
    });
  });
});
