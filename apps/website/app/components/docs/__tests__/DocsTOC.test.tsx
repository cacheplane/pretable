import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DocsTOC } from "../DocsTOC";

const HEADINGS = [
  { depth: 2 as const, text: "A", slug: "a" },
  { depth: 3 as const, text: "B", slug: "b" },
  { depth: 2 as const, text: "C", slug: "c" },
];

/** Document positions. `scroll` is how far the page has moved. */
const TOPS: Record<string, number> = { a: 200, b: 600, c: 1000 };
let scroll = 0;

const current = () =>
  [...document.querySelectorAll("[aria-current]")].map((el) => el.textContent);
const scrollTo = (y: number) => {
  scroll = y;
  act(() => {
    window.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(50);
  });
};
const renderPage = () => {
  render(
    <>
      <DocsTOC headings={HEADINGS} />
      {HEADINGS.map(({ slug }) => (
        <h2 id={slug} key={slug}>
          heading {slug}
        </h2>
      ))}
    </>,
  );
  act(() => {
    vi.advanceTimersByTime(50);
  });
};

beforeEach(() => {
  scroll = 0;
  window.location.hash = "";
  vi.useFakeTimers();
  // Where a jump lands on a docs page: 64px header plus 24px.
  document.documentElement.style.setProperty("scroll-padding-top", "88px");
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      return new DOMRect(0, (TOPS[this.id] ?? 0) - scroll, 100, 30);
    },
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.documentElement.removeAttribute("style");
});

describe("DocsTOC", () => {
  it("renders headings as links", () => {
    renderPage();
    expect(screen.getByRole("link", { name: "A" })).toHaveAttribute(
      "href",
      "#a",
    );
  });

  it("returns null for empty headings", () => {
    const { container } = render(<DocsTOC headings={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("marks the last heading at or above the line where a jump lands", () => {
    renderPage();
    expect(current()).toEqual([]);
    scrollTo(110); // A at 90, just below the line
    expect(current()).toEqual([]);
    scrollTo(112); // A at 88, on it
    expect(current()).toEqual(["A"]);
    scrollTo(700);
    expect(current()).toEqual(["B"]);
    scrollTo(150);
    expect(current()).toEqual(["A"]);
  });

  it("follows the line when the header height changes it", () => {
    document.documentElement.style.setProperty("scroll-padding-top", "120px");
    renderPage();
    scrollTo(80); // A at 120
    expect(current()).toEqual(["A"]);
  });

  it("keeps a followed link marked until the reader scrolls", () => {
    renderPage();
    fireEvent.click(screen.getByRole("link", { name: "C" }));
    // The page ends before C reaches the line.
    scrollTo(700);
    expect(current()).toEqual(["C"]);
    fireEvent.wheel(document.body);
    scrollTo(650);
    expect(current()).toEqual(["B"]);
  });

  it("lets go of a followed link when the page comes to rest elsewhere", () => {
    renderPage();
    fireEvent.click(screen.getByRole("link", { name: "C" }));
    scrollTo(700);
    act(() => vi.advanceTimersByTime(200));
    expect(current()).toEqual(["C"]);
    // Find in page, or a scrollbar drag: a scroll and no other event.
    scrollTo(650);
    act(() => vi.advanceTimersByTime(200));
    expect(current()).toEqual(["B"]);
  });

  it("keeps a followed link marked when the page above it changes height", () => {
    renderPage();
    fireEvent.click(screen.getByRole("link", { name: "C" }));
    scrollTo(700);
    act(() => vi.advanceTimersByTime(200));
    // Scroll anchoring: the page scrolls and the heading stays put.
    TOPS.c = 1100;
    scrollTo(800);
    act(() => vi.advanceTimersByTime(200));
    TOPS.c = 1000;
    expect(current()).toEqual(["C"]);
  });

  it("marks the section in the address on load", () => {
    window.location.hash = "#c";
    renderPage();
    expect(current()).toEqual(["C"]);
  });
});
