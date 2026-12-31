import { render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import Demo from "../demo";
import { FIRST_REPLY, INTERVAL_MS, SECOND_REPLY } from "../scripted-partials";
import { holdFrames } from "./frames";

const GROWTH_TICKS = 4;

/**
 * The StrictMode twin of `demo.test.tsx`. See the sibling file in
 * `streaming-chat-grid/__tests__/strict-mode.test.tsx` for why a non-StrictMode
 * render cannot see this class of failure: production builds do not rehearse
 * effects, so a row model disposed in an effect cleanup keeps working there
 * while `next dev` renders a blank grid.
 *
 * This example shipped that bug alongside the chat grid. Deleting
 * `useDisposeOnUnmount` from `PartialRowGrid.tsx` must fail this test.
 */
describe("partial-row-stream under StrictMode", () => {
  let frames: ReturnType<typeof holdFrames>;
  beforeEach(() => {
    frames = holdFrames();
  });
  afterEach(() => {
    frames.release();
  });

  it("still seeds, creates and grows its rows when effects are rehearsed", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});

    render(
      <StrictMode>
        <Demo />
      </StrictMode>,
    );

    await frames.play((GROWTH_TICKS - 1) * INTERVAL_MS);

    // Header + msg-1 (seeded) + msg-2 (built by createRow). Asserting the rows,
    // not just that it mounted: the failure mode renders a header and no data.
    expect(screen.getAllByRole("row")).toHaveLength(3);
    const cells = screen
      .getAllByRole("gridcell")
      .map((cell) => cell.textContent ?? "");
    expect(cells).toContain(FIRST_REPLY.slice(0, GROWTH_TICKS));
    expect(cells).toContain(SECOND_REPLY.slice(0, GROWTH_TICKS));
  });
});
