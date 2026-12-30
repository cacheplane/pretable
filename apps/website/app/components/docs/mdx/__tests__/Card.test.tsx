import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Card, CardGroup } from "../Card";

describe("Card", () => {
  it("renders link with title and description", () => {
    render(
      <Card title="Get started" href="/docs/getting-started">
        Body
      </Card>,
    );
    const link = screen.getByRole("link", { name: /Get started/i });
    expect(link).toHaveAttribute("href", "/docs/getting-started");
    expect(screen.getByText("Body")).toBeInTheDocument();
  });
});

describe("Card body from MDX", () => {
  it("drops the paragraph MDX wraps a block-style body in", () => {
    render(
      <Card title="Get started" href="/docs/getting-started">
        <p>Body</p>
      </Card>,
    );
    expect(screen.getByText("Body").tagName).not.toBe("P");
  });
});

describe("CardGroup", () => {
  it("renders its children", () => {
    render(
      <CardGroup cols={3}>
        <div>one</div>
        <div>two</div>
      </CardGroup>,
    );
    expect(screen.getByText("one").parentElement).toBe(
      screen.getByText("two").parentElement,
    );
  });
});
