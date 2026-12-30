"use client";

import { useEffect, useRef, useState } from "react";

import type { DocsHeading } from "../../../lib/docs/extract-headings";
import { cx } from "../ui/cx";
import { keepInView } from "./keepInView";

/** Keys that scroll the page, so the reader has moved on from a jump. */
const SCROLL_KEYS = new Set([
  "PageUp",
  "PageDown",
  "Home",
  "End",
  "ArrowUp",
  "ArrowDown",
  " ",
]);

function hashSlug(): string {
  try {
    return decodeURIComponent(window.location.hash.slice(1));
  } catch {
    return "";
  }
}

/**
 * The page's sections, with the one being read marked. That is the last heading
 * at or above the line where a jump lands, which is the page's
 * `scroll-padding-top` and so follows `--header-h`.
 *
 * A jump to a section near the end cannot bring its heading up to that line. So
 * the target of a jump stays marked until the reader scrolls.
 */
export function DocsTOC({ headings }: { headings: DocsHeading[] }) {
  const [activeSlug, setActiveSlug] = useState<string | null>(null);
  const pinnedRef = useRef<string | null>(null);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (headings.length === 0) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      if (pinnedRef.current) {
        setActiveSlug(pinnedRef.current);
        return;
      }
      const line =
        (Number.parseFloat(
          getComputedStyle(document.documentElement).scrollPaddingTop,
        ) || 0) + 1;
      let current: string | null = null;
      for (const { slug } of headings) {
        const el = document.getElementById(slug);
        if (!el) continue;
        if (el.getBoundingClientRect().top > line) break;
        current = slug;
      }
      setActiveSlug(current);
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(update);
    };
    const pinHash = () => {
      const slug = hashSlug();
      pinnedRef.current = headings.some((h) => h.slug === slug) ? slug : null;
      schedule();
    };
    const unpin = (event: Event) => {
      if (event instanceof KeyboardEvent && !SCROLL_KEYS.has(event.key)) return;
      // The list scrolls on its own, and a press there is about to pin.
      if (
        event.target instanceof Node &&
        navRef.current?.contains(event.target)
      ) {
        return;
      }
      pinnedRef.current = null;
    };

    pinHash();
    window.addEventListener("hashchange", pinHash);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    const releases = ["wheel", "touchmove", "pointerdown", "keydown"];
    for (const type of releases) {
      window.addEventListener(type, unpin, { passive: true });
    }
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", pinHash);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      for (const type of releases) window.removeEventListener(type, unpin);
    };
  }, [headings]);

  useEffect(() => {
    keepInView(navRef.current?.querySelector('[aria-current="location"]'));
  }, [activeSlug]);

  if (headings.length === 0) return null;
  return (
    <nav aria-labelledby="toc-label" ref={navRef}>
      <p
        className="mb-2 pl-4 text-caption font-semibold text-ink"
        id="toc-label"
      >
        On this page
      </p>
      <ul>
        {headings.map((h) => {
          const active = h.slug === activeSlug;
          return (
            <li key={h.slug}>
              <a
                aria-current={active ? "location" : undefined}
                className={cx(
                  "relative block rounded-input py-1 text-[13px] leading-5 wrap-anywhere no-underline transition-colors duration-150 hover:text-ink",
                  h.depth === 3 ? "pl-7" : "pl-4",
                  active
                    ? "text-ink before:absolute before:top-[11px] before:left-0.5 before:size-1.5 before:rounded-pill before:bg-accent"
                    : "text-muted",
                )}
                href={`#${h.slug}`}
                onClick={() => {
                  // Following the same link twice changes no hash.
                  pinnedRef.current = h.slug;
                  setActiveSlug(h.slug);
                }}
              >
                {h.text}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
