"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { cx } from "../../ui/cx";

/**
 * A box that scrolls sideways when its content is wider than it is.
 *
 * While it scrolls it is a labelled region in the tab order, so a keyboard can
 * reach it and the arrow keys can move it. When everything fits it is a plain
 * box: most fences and tables fit, and a tab stop on each would be noise. It
 * starts as a region, which is the safe answer without JavaScript.
 */
export function ScrollRegion({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(true);

  useEffect(() => {
    const box = ref.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const measure = () => setScrolls(box.scrollWidth > box.clientWidth + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={cx("max-w-full overflow-x-auto", className)}
      {...(scrolls ? { role: "region", "aria-label": label, tabIndex: 0 } : {})}
    >
      {children}
    </div>
  );
}
