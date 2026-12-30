import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useStepLoop } from "../showcase/useStepLoop";

let setOnScreen: (...entries: boolean[]) => void;

function run(reducedMotion: boolean) {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        setOnScreen = (...entries) =>
          callback(entries.map((isIntersecting) => ({ isIntersecting })));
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
    expect(step.current.step).toBe(2);
    act(() => setOnScreen(true));
    tick(100);
    expect(step.current.step).toBe(3);
    tick(100);
    expect(step.current.step).toBe(4);
    tick(900);
    expect(step.current.step).toBe(4);
    tick(100);
    expect(step.current.step).toBe(2);
  });

  it("stops where it is when it leaves the screen", () => {
    const step = run(false);
    act(() => setOnScreen(true));
    tick(100);
    act(() => setOnScreen(false));
    tick(5000);
    expect(step.current.step).toBe(3);
  });

  it("goes by the newest crossing when several arrive at once", () => {
    const step = run(false);
    act(() => setOnScreen(false, true));
    tick(100);
    expect(step.current.step).toBe(3);
    act(() => setOnScreen(true, false));
    tick(5000);
    expect(step.current.step).toBe(3);
  });

  it("pauses on the current step and resumes from it", () => {
    const step = run(false);
    act(() => setOnScreen(true));
    tick(100);
    act(() => step.current.toggle());
    tick(5000);
    expect(step.current).toMatchObject({ step: 3, paused: true });
    act(() => step.current.toggle());
    tick(100);
    expect(step.current).toMatchObject({ step: 4, paused: false });
  });

  it("with reduced motion shows the finished state until it is started", () => {
    const step = run(true);
    act(() => setOnScreen(true));
    tick(5000);
    expect(step.current).toMatchObject({ step: 4, paused: true });
    act(() => step.current.toggle());
    expect(step.current.step).toBe(2);
    tick(100);
    expect(step.current.step).toBe(3);
  });
});
