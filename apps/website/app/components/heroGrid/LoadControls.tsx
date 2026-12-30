"use client";

import type { KeyboardEvent } from "react";

import { PlaybackButton } from "../showcase/PlaybackButton";
import { cx } from "../ui/cx";
import { useHydrated } from "../useHydrated";
import { useControlState } from "./controlState";
import type { MarketTier } from "./replay-engine";

const TIERS: readonly { value: MarketTier; label: string }[] = [
  { value: "calm", label: "Calm" },
  { value: "active", label: "Active" },
  { value: "volatile", label: "Volatile" },
];

const STEP: Record<string, number | undefined> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

/** Pause and activity tier for the hero's market replay. */
export function LoadControls() {
  const { tier, setTier, isPaused, setIsPaused } = useControlState();
  const hydrated = useHydrated();

  // One tab stop for the group, arrows inside it (the ARIA radio pattern).
  const onTierKey = (event: KeyboardEvent<HTMLButtonElement>, at: number) => {
    const step = STEP[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = (at + step + TIERS.length) % TIERS.length;
    setTier(TIERS[next].value);
    event.currentTarget.parentElement
      ?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
      [next]?.focus();
  };

  return (
    <div
      aria-label="Market stream controls"
      className="flex w-full flex-wrap items-center gap-x-4 gap-y-1"
      data-hydrated={hydrated}
      role="group"
    >
      <div className="flex items-center gap-1">
        {/* Pulled out so the glyph lines up with the grid's own text. */}
        <PlaybackButton
          className="-ml-1.5 md:-ml-2.5"
          onToggle={() => setIsPaused(!isPaused)}
          paused={isPaused}
          subject="market"
        />
        <div
          aria-label="Market activity"
          className="flex items-center"
          role="radiogroup"
        >
          {TIERS.map(({ value, label }, index) => {
            const active = tier === value;
            return (
              <button
                aria-checked={active}
                className="group flex h-11 cursor-pointer items-center rounded-pill px-0.5"
                key={value}
                onClick={() => setTier(value)}
                onKeyDown={(event) => onTierKey(event, index)}
                role="radio"
                tabIndex={active ? 0 : -1}
                type="button"
              >
                <span
                  className={cx(
                    "inline-flex h-9 items-center rounded-pill border px-2.5 text-caption transition-colors duration-150 md:px-4",
                    active
                      ? "border-accent-tint-border bg-accent-tint font-semibold text-ink"
                      : "border-transparent font-normal text-secondary group-hover:bg-surface-hover group-hover:text-ink",
                  )}
                >
                  {/* The hidden copy holds the bold width, so nothing shifts. */}
                  <span
                    className="inline-grid justify-items-center after:invisible after:h-0 after:overflow-hidden after:font-semibold after:content-[attr(data-label)/'']"
                    data-label={label}
                  >
                    {label}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <p className="text-caption text-muted max-md:hidden md:mr-1 md:ml-auto">
        Prices move while an analyst agent writes notes.
      </p>
    </div>
  );
}
