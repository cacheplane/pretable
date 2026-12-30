import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ApiReference } from "../ApiReference";

describe("ApiReference", () => {
  it("indexes the top-level sections above the page", () => {
    render(
      <ApiReference
        headings={[
          { depth: 2, text: "createGrid", slug: "creategrid" },
          { depth: 3, text: "Options", slug: "options" },
          { depth: 2, text: "See also", slug: "see-also" },
        ]}
      >
        <p>body</p>
      </ApiReference>,
    );
    const index = screen.getByRole("navigation", {
      name: "Reference sections",
    });
    expect(
      within(index)
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([
      ["createGrid", "#creategrid"],
      ["See also", "#see-also"],
    ]);
    expect(
      index.compareDocumentPosition(screen.getByText("body")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
