"use client";

import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void) {
  const query = window.matchMedia?.(QUERY);
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia?.(QUERY).matches ?? false,
    () => false,
  );
}

/**
 * False until two frames after the component mounts. A grid that mounts with
 * wrapped text in a flex column sizes its rows for the column's minimum width
 * and keeps them, so a demo mounts without its long text and adds it then.
 */
export function useLaidOut(): boolean {
  const [laidOut, setLaidOut] = useState(false);
  useEffect(() => {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setLaidOut(true));
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return laidOut;
}

/**
 * True while at least a fifth of the element is on screen. It turns true two
 * frames late, so a grid inside has measured its own width by then.
 */
export function useOnScreen<T extends Element>(ref: RefObject<T | null>) {
  const [onScreen, setOnScreen] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    let frame = 0;
    const observer = new IntersectionObserver(
      (entries) => {
        // A busy page can deliver several crossings at once. The last is now.
        cancelAnimationFrame(frame);
        if (!entries.at(-1)?.isIntersecting) {
          setOnScreen(false);
          return;
        }
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => setOnScreen(true));
        });
      },
      { threshold: 0.2 },
    );
    observer.observe(node);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [ref]);
  return onScreen;
}

export interface Playback<T extends Element> {
  /** Goes on the demo. Playback only advances while it is on screen. */
  ref: RefObject<T | null>;
  step: number;
  playing: boolean;
  finished: boolean;
  /** Plays, pauses, or starts over once finished. */
  toggle: () => void;
}

/**
 * Drives a scripted demo from step `first` to `last`, once, while it is on screen.
 * People who ask for reduced motion get the finished state and can still press
 * play.
 */
export function usePlayback<T extends Element = HTMLDivElement>({
  first = 0,
  last,
  intervalMs,
  hold = false,
}: {
  /** Where playback opens, and where it starts over. */
  first?: number;
  last: number;
  intervalMs: number;
  /** Stops the clock without changing the play state. */
  hold?: boolean;
}): Playback<T> {
  const ref = useRef<T | null>(null);
  const reduced = useReducedMotion();
  const onScreen = useOnScreen(ref);
  // Null until the visitor chooses. Until then, motion preference decides.
  const [choice, setChoice] = useState<boolean | null>(null);
  const [counted, setCounted] = useState(first);

  const still = choice === null && reduced;
  // The finished text waits for layout, for the reason given in useLaidOut.
  const step = still && onScreen ? last : counted;
  const finished = still || step >= last;
  const playing = !finished && (choice ?? !reduced);

  const running = playing && onScreen && !hold;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(
      () => setCounted((current) => Math.min(last, current + 1)),
      intervalMs,
    );
    return () => clearInterval(timer);
  }, [running, last, intervalMs]);

  const toggle = useCallback(() => {
    if (finished) {
      setCounted(first);
      setChoice(true);
    } else {
      setChoice(!playing);
    }
  }, [finished, first, playing]);

  return { ref, step, playing, finished, toggle };
}
