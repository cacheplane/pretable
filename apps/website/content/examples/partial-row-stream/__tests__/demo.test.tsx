import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import Demo from "../demo";
import { FIRST_REPLY, INTERVAL_MS, SECOND_REPLY } from "../scripted-partials";
import { holdFrames } from "./frames";

// Both scripted replies advance one character per INTERVAL_MS; give the
// longer of the two enough ticks to fully land, plus the sleep that follows
// its final partial.
const FULL_DURATION_MS =
  Math.max(FIRST_REPLY.length, SECOND_REPLY.length) * INTERVAL_MS + INTERVAL_MS;

describe("partial-row-stream demo", () => {
  let frames: ReturnType<typeof holdFrames>;
  beforeEach(() => {
    frames = holdFrames();
  });
  afterEach(() => {
    frames.release();
    vi.restoreAllMocks();
  });

  it("seeds msg-1 up front, then creates msg-2 via createRow and grows both in place", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    render(<Demo />);

    // "msg-1" is seeded before either stream connects; "msg-2" is not —
    // only the header row and msg-1 exist at first paint.
    expect(screen.getAllByRole("row")).toHaveLength(2);

    const cells = () =>
      screen.getAllByRole("gridcell").map((cell) => cell.textContent ?? "");
    // Part way, both rows hold the same length of their own text.
    await frames.play(INTERVAL_MS * 9);
    expect(cells()).toContain(FIRST_REPLY.slice(0, 10));
    expect(cells()).toContain(SECOND_REPLY.slice(0, 10));

    await frames.play(FULL_DURATION_MS);

    // "msg-2" now exists: createRow built it from its first partial after
    // onIssue reported the unknown target.
    expect(screen.getAllByRole("row")).toHaveLength(3);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("unknown-update-id"),
    );

    expect(cells()).toContain(FIRST_REPLY);
    expect(cells()).toContain(SECOND_REPLY);

    warnSpy.mockRestore();
  });

  it("stops while paused and carries on from there", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    render(<Demo />);
    const text = () =>
      screen.getAllByRole("gridcell").map((cell) => cell.textContent ?? "");

    await frames.play(INTERVAL_MS * 5);
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await frames.play(INTERVAL_MS * 2);
    const paused = text();
    expect(paused).not.toContain(FIRST_REPLY);
    await frames.play(FULL_DURATION_MS);
    expect(text()).toEqual(paused);

    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    await frames.play(FULL_DURATION_MS);
    expect(text()).toContain(FIRST_REPLY);
    expect(screen.getByRole("button", { name: "Play again" })).toBeTruthy();
  });

  it("opens on the finished rows under reduced motion", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    render(<Demo />);
    await frames.play(INTERVAL_MS * 2);
    const text = screen
      .getAllByRole("gridcell")
      .map((cell) => cell.textContent ?? "");
    expect(text).toContain(FIRST_REPLY);
    expect(text).toContain(SECOND_REPLY);
  });
});
