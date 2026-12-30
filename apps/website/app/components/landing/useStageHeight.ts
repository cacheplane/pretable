"use client";

import { type RefObject, useLayoutEffect, useState } from "react";

/**
 * The inner height of a DemoStage whose size changes at a breakpoint. A grid
 * takes its height as a number, so it has to be told. `initial` is what the
 * server renders with: use the tallest, since the stage clips what is over.
 */
export function useStageHeight(
  ref: RefObject<HTMLElement | null>,
  initial: number,
): number {
  const [height, setHeight] = useState(initial);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      if (node.clientHeight > 0) setHeight(node.clientHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref]);
  return height;
}
