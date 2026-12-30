import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useStepLoop } from "../showcase/useStepLoop";

let setOnScreen: (onScreen: boolean) => void;

function run(reducedMotion: boolean) {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        setOnScreen = (isIntersecting) => callback([{ isIntersecting }]);
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", () => ({ matches: reducedMotion }));
  const ref = { current: document.createElement("div") };
  return renderHook(() =>
    useStepLoop(ref, { firstStep: 2, lastStep: 4, stepMs: 100, holdMs: 1000 }),
  ).result;
}

const tick = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe("useStepLoop", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("waits off screen, then steps, holds and starts again", () => {
    const step = run(false);
    tick(500);
    expect(step.current).toBe(2);
    act(() => setOnScreen(true));
    tick(100);
    expect(step.current).toBe(3);
    tick(100);
    expect(step.current).toBe(4);
    tick(900);
    expect(step.current).toBe(4);
    tick(100);
    expect(step.current).toBe(2);
  });

  it("stops where it is when it leaves the screen", () => {
    const step = run(false);
    act(() => setOnScreen(true));
    tick(100);
    act(() => setOnScreen(false));
    tick(5000);
    expect(step.current).toBe(3);
  });

  it("shows the finished state and never moves with reduced motion", () => {
    const step = run(true);
    act(() => setOnScreen(true));
    tick(5000);
    expect(step.current).toBe(4);
  });
});
