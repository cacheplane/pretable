import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CopyPromptButton } from "../../app/components/CopyPromptButton";

const PROMPT = "AGENT PROMPT FIXTURE";

describe("CopyPromptButton", () => {
  let writeText: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, {
      clipboard: { writeText },
    });
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("renders an accessible button with the default label", () => {
    render(<CopyPromptButton prompt={PROMPT} />);
    expect(
      screen.getByRole("button", { name: "Copy agent prompt" }),
    ).toBeInTheDocument();
  });

  it("writes the prompt to the clipboard on click", () => {
    render(<CopyPromptButton prompt={PROMPT} />);
    fireEvent.click(screen.getByRole("button"));
    expect(writeText).toHaveBeenCalledWith(PROMPT);
  });

  it("announces the copy, then clears the message", async () => {
    render(<CopyPromptButton prompt={PROMPT} />);
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole("button"));
    await vi.waitFor(() => expect(status).toHaveTextContent("Copied"));
    act(() => vi.advanceTimersByTime(1700));
    expect(status).toBeEmptyDOMElement();
  });

  it("says so when the browser refuses the copy", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    render(<CopyPromptButton prompt={PROMPT} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button"));
    });
    expect(writeText).toHaveBeenCalled();
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent(/^Copy failed$/);
    act(() => vi.advanceTimersByTime(4100));
    expect(status).toBeEmptyDOMElement();
  });
});
