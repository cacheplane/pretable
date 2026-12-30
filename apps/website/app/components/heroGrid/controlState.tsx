"use client";

import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

/** Market activity tier. Gates tick density in the replay engine, not playback speed. */
export type RateTier = 10 | 60 | 250;

export interface HeroGridControlState {
  ratePerSec: RateTier;
  setRatePerSec: (rate: RateTier) => void;
  isPaused: boolean;
  setIsPaused: (paused: boolean) => void;
  /** False while the grid is scrolled well out of view, so it stops working. */
  isOnScreen: boolean;
  setIsOnScreen: (onScreen: boolean) => void;
  isPlaying: boolean;
}

const ControlStateContext = createContext<HeroGridControlState | null>(null);

export function ControlStateProvider({ children }: { children: ReactNode }) {
  const [ratePerSec, setRatePerSec] = useState<RateTier>(60);
  const [isPaused, setIsPaused] = useState(false);
  const [isOnScreen, setIsOnScreen] = useState(true);

  const value = useMemo<HeroGridControlState>(
    () => ({
      ratePerSec,
      setRatePerSec,
      isPaused,
      setIsPaused,
      isOnScreen,
      setIsOnScreen,
      isPlaying: !isPaused && isOnScreen,
    }),
    [ratePerSec, isPaused, isOnScreen],
  );

  return (
    <ControlStateContext.Provider value={value}>
      {children}
    </ControlStateContext.Provider>
  );
}

export function useControlState(): HeroGridControlState {
  const ctx = useContext(ControlStateContext);
  if (!ctx) {
    throw new Error("useControlState must be used inside ControlStateProvider");
  }
  return ctx;
}
