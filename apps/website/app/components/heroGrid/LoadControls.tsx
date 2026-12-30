"use client";

import type { KeyboardEvent } from "react";

import { cx } from "../ui/cx";
import { useHydrated } from "../useHydrated";
import { useControlState, type RateTier } from "./controlState";
import { useFrameStats } from "./useFrameStats";

const TIERS: readonly { value: RateTier; label: string }[] = [
  { value: 10, label: "Calm" },
  { value: 60, label: "Active" },
  { value: 250, label: "Volatile" },
];

const STEP: Record<string, number | undefined> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

function PauseGlyph({ paused }: { paused: boolean }) {
  return (
    <svg
      aria-hidden="true"
      fill="currentColor"
      height="16"
      viewBox="0 0 16 16"
      width="16"
    >
      <path d={paused ? "M5 3l8 5-8 5z" : "M4 3h3v10H4zM9 3h3v10H9z"} />
    </svg>
  );
}

/** Pause, load tier and live frame numbers for the hero's market replay. */
export function LoadControls() {
  const { ratePerSec, setRatePerSec, isPaused, setIsPaused, isPlaying } =
    useControlState();
  const { fps, p95Ms } = useFrameStats();
  const hydrated = useHydrated();

  // One tab stop for the group, arrows inside it (the ARIA radio pattern).
  const onTierKey = (event: KeyboardEvent<HTMLButtonElement>, at: number) => {
    const step = STEP[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = (at + step + TIERS.length) % TIERS.length;
    setRatePerSec(TIERS[next].value);
    event.currentTarget.parentElement
      ?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
      [next]?.focus();
  };

  return (
    <div
      aria-label="Market stream controls"
      className="flex w-full flex-wrap items-center gap-x-4 gap-y-1"
      data-hydrated={hydrated}
      role="toolbar"
    >
      <div className="flex items-center gap-1">
        <button
          aria-label={isPaused ? "Resume market" : "Pause market"}
          className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-pill text-ink transition-colors duration-150 hover:bg-surface-hover"
          onClick={() => setIsPaused(!isPaused)}
          type="button"
        >
          <PauseGlyph paused={isPaused} />
        </button>
        <div
          aria-label="Market activity"
          className="flex items-center"
          role="radiogroup"
        >
          {TIERS.map(({ value, label }, index) => {
            const active = ratePerSec === value;
            return (
              <button
                aria-checked={active}
                className="group flex h-11 cursor-pointer items-center px-0.5"
                key={value}
                onClick={() => setRatePerSec(value)}
                onKeyDown={(event) => onTierKey(event, index)}
                role="radio"
                tabIndex={active ? 0 : -1}
                type="button"
              >
                <span
                  className={cx(
                    "inline-flex h-9 items-center rounded-pill border px-2.5 text-caption font-semibold transition-colors duration-150 md:px-4",
                    active
                      ? "border-accent-tint-border bg-accent-tint text-ink"
                      : "border-transparent text-muted group-hover:bg-surface-hover group-hover:text-ink",
                  )}
                >
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <p
        className="flex min-h-7 items-center gap-x-2 pl-2 text-caption md:gap-x-4 whitespace-nowrap text-muted tabular-nums md:ml-auto md:pl-0"
        data-testid="stream-stats"
      >
        <span>{isPlaying ? ratePerSec : 0} ticks/s</span>
        <span>
          {p95Ms > 0 ? p95Ms.toFixed(1) : "0.0"} ms p95
          <span className="hidden md:inline"> frame</span>
        </span>
        <span>{fps} fps</span>
      </p>
    </div>
  );
}
