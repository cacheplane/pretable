"use client";

import { type RefObject, useCallback, useEffect, useState } from "react";

/** Client only: call it from an effect, an event or a component that mounts late. */
export const prefersReducedMotion = () =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

export interface StepLoop {
  step: number;
  paused: boolean;
  toggle: () => void;
}

/**
 * Counts from firstStep to lastStep, holds, and starts again. Runs only while
 * `ref` is on screen. With reduced motion it opens paused on the last step,
 * which is the complete picture, and runs only if the reader starts it.
 */
export function useStepLoop(
  ref: RefObject<Element | null>,
  {
    firstStep,
    lastStep,
    stepMs,
    holdMs = 5000,
  }: { firstStep: number; lastStep: number; stepMs: number; holdMs?: number },
): StepLoop {
  const [paused, setPaused] = useState(prefersReducedMotion);
  const [step, setStep] = useState(paused ? lastStep : firstStep);
  const [onScreen, setOnScreen] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    // Entries queue in time order, so the last one is where things stand.
    const observer = new IntersectionObserver((entries) =>
      setOnScreen(entries.at(-1)?.isIntersecting ?? false),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);

  useEffect(() => {
    if (paused || !onScreen) return;
    const done = step >= lastStep;
    const timer = setTimeout(
      () => setStep(done ? firstStep : step + 1),
      done ? holdMs : stepMs,
    );
    return () => clearTimeout(timer);
  }, [paused, onScreen, step, firstStep, lastStep, stepMs, holdMs]);

  const toggle = useCallback(() => {
    // Resuming a finished run starts it over, so the press shows a result.
    if (paused && step >= lastStep) setStep(firstStep);
    setPaused(!paused);
  }, [paused, step, firstStep, lastStep]);

  return { step, paused, toggle };
}
