import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ControlStateProvider, useControlState } from "../controlState";

const renderControls = () =>
  renderHook(() => useControlState(), { wrapper: ControlStateProvider });

describe("controlState", () => {
  it("starts playing at the middle tier", () => {
    const { result } = renderControls();
    expect(result.current.tier).toBe("active");
    expect(result.current.isPaused).toBe(false);
    expect(result.current.isPlaying).toBe(true);
  });

  it("setTier changes the tier", () => {
    const { result } = renderControls();
    act(() => result.current.setTier("volatile"));
    expect(result.current.tier).toBe("volatile");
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
