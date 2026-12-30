"use client";

import { type RefObject, useEffect, useState } from "react";

/**
 * Counts from firstStep to lastStep, holds, and starts again. Runs only while `ref` is on
 * screen. With reduced motion it stays on the last step, which is the complete
 * picture.
 */
export function useStepLoop(
  ref: RefObject<Element | null>,
  {
    firstStep,
    lastStep,
    stepMs,
    holdMs = 5000,
  }: { firstStep: number; lastStep: number; stepMs: number; holdMs?: number },
): number {
  const [still] = useState(
    () =>
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
  );
  const [step, setStep] = useState(still ? lastStep : firstStep);
  const [onScreen, setOnScreen] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) =>
      setOnScreen(entry?.isIntersecting ?? false),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);

  useEffect(() => {
    if (still || !onScreen) return;
    const done = step >= lastStep;
    const timer = setTimeout(
      () => setStep(done ? firstStep : step + 1),
      done ? holdMs : stepMs,
    );
    return () => clearTimeout(timer);
  }, [still, onScreen, step, firstStep, lastStep, stepMs, holdMs]);

  return step;
}
