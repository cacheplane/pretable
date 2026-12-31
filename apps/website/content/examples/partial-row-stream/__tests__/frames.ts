import { act } from "@testing-library/react";
import { vi } from "vitest";

/**
 * Plays the scripted streams without drawing a frame for every partial.
 *
 * The scripts sleep on `setTimeout` and `connectPartialStream` batches on
 * `requestAnimationFrame`. A fake clock that owns both draws the grid once per
 * partial, which is over a hundred grid renders for one run of the script. Here
 * the clock owns only `setTimeout` and frames wait until they are asked for, so
 * any stretch of script costs one frame, as it does on a busy page.
 */
export function holdFrames() {
  let frames = new Map<number, FrameRequestCallback>();
  let lastId = 0;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++lastId, callback);
    return lastId;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));

  return {
    /** Runs the script for `ms`, then draws one frame. */
    play: (ms: number) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
        const due = frames;
        frames = new Map();
        for (const callback of due.values()) callback(performance.now());
      }),
    release() {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    },
  };
}
