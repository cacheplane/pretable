import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DocsSearch, DocsSearchTrigger } from "../DocsSearch";

const entry = (slug: string, title: string, body = "") => ({
  slug,
  title,
  description: "d",
  nav: "Grid",
  headings: [],
  body,
});
const STREAMING = entry("/docs/streaming", "Streaming");
const THEMING = entry("/docs/theming", "Theming");

function setup(index: unknown[] = [STREAMING, THEMING]) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({ json: () => Promise.resolve(index) }),
  );
  return render(
    <>
      <DocsSearchTrigger />
      <DocsSearch />
    </>,
  );
}
const pressCmdK = () => fireEvent.keyDown(window, { key: "k", metaKey: true });
const type = (value: string) =>
  fireEvent.change(screen.getByRole("combobox"), { target: { value } });
const names = () =>
  screen.getAllByRole("option").map((el) => el.getAttribute("href"));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("DocsSearch", () => {
  it("opens on Cmd+K with the field focused, closes on Esc", async () => {
    setup();
    pressCmdK();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("combobox")).toHaveFocus();
    await screen.findAllByRole("option");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens from the trigger and gives focus back to it", async () => {
    setup();
    const trigger = screen.getByRole("button", { name: "Search docs" });
    fireEvent.click(trigger);
    expect(screen.getByRole("combobox")).toHaveFocus();
    await screen.findAllByRole("option");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(trigger).toHaveFocus();
  });

  it.each([
    ["MacIntel", "⌘K"],
    ["Win32", "Ctrl K"],
    ["Linux x86_64", "Ctrl K"],
  ])("shows the shortcut for %s", (platform, hint) => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
    const { container } = setup();
    expect(container.querySelector("kbd")).toHaveTextContent(hint);
  });

  it("filters results by title match", async () => {
    setup();
    pressCmdK();
    await screen.findAllByRole("option");
    type("stream");
    expect(names()).toEqual(["/docs/streaming"]);
  });

  it("ranks exact-prefix title match above body match", async () => {
    setup([
      entry("/docs/api", "Other", "Streaming is mentioned here once."),
      STREAMING,
    ]);
    pressCmdK();
    await screen.findAllByRole("option");
    type("stream");
    expect(names()[0]).toBe("/docs/streaming");
  });

  it("moves the selection with the arrow keys, wrapping, and opens it with Enter", async () => {
    setup();
    pressCmdK();
    await screen.findAllByRole("option");
    const input = screen.getByRole("combobox");
    const selected = () =>
      document.getElementById(input.getAttribute("aria-activedescendant")!);

    expect(selected()).toHaveAttribute("href", "/docs/streaming");
    expect(selected()).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(selected()).toHaveAttribute("href", "/docs/theming");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(selected()).toHaveAttribute("href", "/docs/streaming");
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(selected()).toHaveAttribute("href", "/docs/theming");

    const followed = vi.fn((event: Event) => event.preventDefault());
    selected()?.addEventListener("click", followed);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(followed).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("starts from the first result again after typing", async () => {
    setup();
    pressCmdK();
    await screen.findAllByRole("option");
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowDown" });
    type("ming");
    expect(screen.getAllByRole("option")[0]).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("says when nothing matches", async () => {
    setup();
    pressCmdK();
    await screen.findAllByRole("option");
    type("zzzzqq");
    expect(screen.getByRole("status")).toHaveTextContent(
      'No pages match "zzzzqq".',
    );
  });

  it("says when the index did not load", async () => {
    setup();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    pressCmdK();
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(/did not load/),
    );
  });
});
