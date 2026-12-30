import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Step, Steps } from "../Steps";

describe("Steps", () => {
  it("numbers each Step in order", () => {
    render(
      <Steps>
        <Step title="First">A body</Step>
        <Step title="Second">B body</Step>
      </Steps>,
    );
    // One list item per step, in order. The painted number is hidden: the list
    // already conveys position.
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "1FirstA body",
      "2SecondB body",
    ]);
    expect(screen.getByText("1")).toHaveAttribute("aria-hidden", "true");
  });
});
