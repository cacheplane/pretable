import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CopyPromptButton } from "../CopyPromptButton";

const stubClipboard = (writeText: () => Promise<void>) =>
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });

describe("CopyPromptButton", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it.each(["link", "button"] as const)(
    "shows and announces a refused copy (%s)",
    async (variant) => {
      stubClipboard(() => Promise.reject(new Error("denied")));
      render(<CopyPromptButton prompt="do it" variant={variant} />);
      const button = screen.getByRole("button", { name: "Copy agent prompt" });
      fireEvent.click(button);
      await vi.waitFor(() =>
        expect(screen.getByRole("status")).toHaveTextContent("Copy failed"),
      );
      expect(button).toHaveTextContent("Copy failed");
      expect(button).not.toContainElement(screen.getByRole("status"));
    },
  );

  it("copies the prompt and announces it", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    stubClipboard(writeText);
    render(<CopyPromptButton prompt="do it" />);
    fireEvent.click(screen.getByRole("button"));
    await vi.waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Copied"),
    );
    expect(writeText).toHaveBeenCalledWith("do it");
  });
});
