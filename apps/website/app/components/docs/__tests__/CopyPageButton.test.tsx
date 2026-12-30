import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CopyPageButton } from "../CopyPageButton";
import { CopyPromptButton } from "../CopyPromptButton";

const writeText = vi.fn();
const press = async (name: RegExp) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await act(async () => {});
};

beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText } });
});
afterEach(() => vi.unstubAllGlobals());

describe("CopyPageButton", () => {
  it("copies the page's .md route and says so", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("# hi"));
    vi.stubGlobal("fetch", fetchMock);
    render(<CopyPageButton path="/docs/grid" />);
    await press(/copy as markdown/i);
    expect(fetchMock).toHaveBeenCalledWith("/docs/grid.md");
    expect(writeText).toHaveBeenCalledWith("# hi");
    expect(await screen.findByRole("status")).toHaveTextContent("Copied");
  });

  it("reports a failed fetch and copies nothing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("oops", { status: 500 })),
    );
    render(<CopyPageButton path="/docs/grid" />);
    await press(/copy as markdown/i);
    expect(await screen.findByRole("status")).toHaveTextContent("Copy failed");
    expect(writeText).not.toHaveBeenCalled();
  });
});

describe("CopyPromptButton", () => {
  it("announces the result from beside the button, not from inside it", () => {
    render(<CopyPromptButton text="do it" />);
    expect(screen.getByRole("status").closest("button")).toBeNull();
  });

  it("copies its text", async () => {
    render(<CopyPromptButton text="do it" />);
    await press(/copy prompt/i);
    expect(writeText).toHaveBeenCalledWith("do it");
  });
});
