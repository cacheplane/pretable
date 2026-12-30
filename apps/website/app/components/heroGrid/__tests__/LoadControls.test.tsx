import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ControlStateProvider } from "../controlState";
import { LoadControls } from "../LoadControls";

const tier = (name: string) => screen.getByRole("radio", { name });

describe("LoadControls", () => {
  beforeEach(() => {
    render(
      <ControlStateProvider>
        <LoadControls />
      </ControlStateProvider>,
    );
  });
  afterEach(cleanup);

  it("is a toolbar that says when it is live", () => {
    expect(
      screen.getByRole("toolbar", { name: "Market stream controls" }),
    ).toHaveAttribute("data-hydrated", "true");
  });

  it("switches tier and shows the new rate", () => {
    expect(tier("Active")).toBeChecked();
    expect(screen.getByTestId("stream-stats")).toHaveTextContent("60 ticks/s");
    fireEvent.click(tier("Volatile"));
    expect(tier("Volatile")).toBeChecked();
    expect(tier("Active")).not.toBeChecked();
    expect(screen.getByTestId("stream-stats")).toHaveTextContent("250 ticks/s");
  });

  it("is one tab stop, with arrows that wrap inside it", () => {
    expect(tier("Active")).toHaveAttribute("tabindex", "0");
    expect(tier("Calm")).toHaveAttribute("tabindex", "-1");
    fireEvent.keyDown(tier("Active"), { key: "ArrowRight" });
    expect(tier("Volatile")).toBeChecked();
    expect(tier("Volatile")).toHaveFocus();
    fireEvent.keyDown(tier("Volatile"), { key: "ArrowRight" });
    expect(tier("Calm")).toBeChecked();
    expect(tier("Calm")).toHaveFocus();
  });

  it("pauses to zero ticks and resumes at the chosen tier", () => {
    fireEvent.click(screen.getByRole("button", { name: "Pause market" }));
    expect(screen.getByTestId("stream-stats")).toHaveTextContent("0 ticks/s");
    expect(tier("Active")).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Resume market" }));
    expect(screen.getByTestId("stream-stats")).toHaveTextContent("60 ticks/s");
  });
});
