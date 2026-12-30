"use client";

import type { ReactNode } from "react";

import { GridPlaceholder } from "./GridPlaceholder";
import { MOUNT_AHEAD } from "./stage";
import { useInView } from "./useInView";

/**
 * Mounts a grid once it comes near the viewport, and holds its place with a
 * still outline until then. The caller sets the height.
 */
export function MountInView({ children }: { children: ReactNode }) {
  const [ref, inView] = useInView<HTMLDivElement>(MOUNT_AHEAD);
  return (
    <div className="h-full" ref={ref}>
      {inView ? children : <GridPlaceholder />}
    </div>
  );
}
