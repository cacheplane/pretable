"use client";

import type { ReactNode } from "react";

import { useInView } from "./useInView";

/** Mounts its children once they come near the viewport. The caller sets the height. */
export function MountInView({ children }: { children: ReactNode }) {
  const [ref, inView] = useInView<HTMLDivElement>();
  return (
    <div className="h-full" ref={ref}>
      {inView ? children : null}
    </div>
  );
}
