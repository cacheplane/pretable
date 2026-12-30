import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ControlStateProvider, useControlState } from "../controlState";

const renderControls = () =>
  renderHook(() => useControlState(), { wrapper: ControlStateProvider });

describe("controlState", () => {
  it("starts playing at the middle tier", () => {
    const { result } = renderControls();
    expect(result.current.ratePerSec).toBe(60);
    expect(result.current.isPaused).toBe(false);
    expect(result.current.isPlaying).toBe(true);
  });

  it("setRatePerSec updates rate", () => {
    const { result } = renderControls();
    act(() => result.current.setRatePerSec(250));
    expect(result.current.ratePerSec).toBe(250);
  });

  it("stops while paused", () => {
    const { result } = renderControls();
    act(() => result.current.setIsPaused(true));
    expect(result.current.isPlaying).toBe(false);
  });

  it("stops off screen and picks up again without touching the pause", () => {
    const { result } = renderControls();
    act(() => result.current.setIsOnScreen(false));
    expect(result.current.isPlaying).toBe(false);
    expect(result.current.isPaused).toBe(false);
    act(() => result.current.setIsOnScreen(true));
    expect(result.current.isPlaying).toBe(true);
  });
});
