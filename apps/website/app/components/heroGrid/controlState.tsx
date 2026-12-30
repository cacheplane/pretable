"use client";

import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import type { MarketTier } from "./replay-engine";

export interface HeroGridControlState {
  tier: MarketTier;
  setTier: (tier: MarketTier) => void;
  isPaused: boolean;
  setIsPaused: (paused: boolean) => void;
  /** False while the grid is scrolled out of view, so it stops working. */
  isOnScreen: boolean;
  setIsOnScreen: (onScreen: boolean) => void;
  isPlaying: boolean;
}

const ControlStateContext = createContext<HeroGridControlState | null>(null);

export function ControlStateProvider({ children }: { children: ReactNode }) {
  const [tier, setTier] = useState<MarketTier>("active");
  const [isPaused, setIsPaused] = useState(false);
  const [isOnScreen, setIsOnScreen] = useState(true);

  const value = useMemo<HeroGridControlState>(
    () => ({
      tier,
      setTier,
      isPaused,
      setIsPaused,
      isOnScreen,
      setIsOnScreen,
      isPlaying: !isPaused && isOnScreen,
    }),
    [tier, isPaused, isOnScreen],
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
