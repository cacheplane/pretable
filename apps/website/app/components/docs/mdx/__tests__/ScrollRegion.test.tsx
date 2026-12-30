import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ScrollRegion } from "../ScrollRegion";

function stubWidths(scrollWidth: number, clientWidth: number) {
  let fire = () => {};
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        fire = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(Element.prototype, "scrollWidth", "get").mockReturnValue(
    scrollWidth,
  );
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(
    clientWidth,
  );
  return () => act(() => fire());
}

describe("ScrollRegion", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("is a labelled region in the tab order while it scrolls", () => {
    const measure = stubWidths(900, 300);
    render(<ScrollRegion label="Table: Name">wide</ScrollRegion>);
    measure();
    expect(screen.getByRole("region", { name: "Table: Name" })).toHaveAttribute(
      "tabindex",
      "0",
    );
  });

  it("is a plain box when everything fits", () => {
    const measure = stubWidths(300, 300);
    render(<ScrollRegion label="Table: Name">narrow</ScrollRegion>);
    measure();
    expect(screen.queryByRole("region")).toBeNull();
    expect(screen.getByText("narrow")).not.toHaveAttribute("tabindex");
  });
});
