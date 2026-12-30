"use client";

import { type RefObject, useEffect, useRef, useState } from "react";

/** Counts the cell nodes currently rendered inside `el`. */
export function countCells(el: Element): number {
  return el.querySelectorAll("[data-pretable-cell]").length;
}

/**
 * Tracks how many `[data-pretable-cell]` nodes are in the DOM inside the
 * returned ref's element, updating live (at most once a frame) as the grid scrolls
 * and virtualizes. Does an initial synchronous count on mount plus a settle
 * pass on the next tick (grid rows mount after this effect). Pass `mounted` when
 * the grid arrives later than this hook does.
 */
export function useRenderedCellCount(mounted = true): {
  ref: RefObject<HTMLDivElement | null>;
  count: number;
} {
  const ref = useRef<HTMLDivElement | null>(null);
  const [count, setCount] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el || !mounted) return;
    const recount = () => setCount(countCells(el));
    recount();
    const settle = setTimeout(recount, 0);
    let raf = 0;
    const recountNextFrame = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        recount();
      });
    };
    // The model builds large tables in slices, so the first rows can land later
    // than the next tick. A row arriving is a direct signal.
    const observer = new MutationObserver(recountNextFrame);
    observer.observe(el, { childList: true, subtree: true });
    // scroll does not bubble, but capture-phase listeners on an ancestor still
    // fire for descendant scroll (the grid's inner viewport).
    el.addEventListener("scroll", recountNextFrame, true);

    return () => {
      clearTimeout(settle);
      observer.disconnect();
      el.removeEventListener("scroll", recountNextFrame, true);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [mounted]);

  return { ref, count };
}
