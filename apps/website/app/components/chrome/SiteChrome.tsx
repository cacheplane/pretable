"use client";

import { useSelectedLayoutSegment } from "next/navigation";
import type { ReactNode } from "react";

import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";

/** The mobile menu makes this element inert, and the skip link targets it. */
export const SITE_CONTENT_ID = "site-content";

/**
 * Header and footer for every page. `/fixtures/*` stays bare: those pages exist
 * for Playwright, which measures them and counts Tab stops from the top.
 */
export function SiteChrome({ children }: { children: ReactNode }) {
  if (useSelectedLayoutSegment() === "fixtures") return children;
  return (
    <>
      <a
        className="fixed top-2 left-2 z-60 inline-flex h-11 -translate-y-20 items-center rounded-pill bg-ink px-5 text-ui font-semibold text-page focus:translate-y-0"
        href={`#${SITE_CONTENT_ID}`}
      >
        Skip to content
      </a>
      <SiteHeader />
      <div
        className="pt-header outline-none"
        id={SITE_CONTENT_ID}
        tabIndex={-1}
      >
        {children}
      </div>
      <SiteFooter />
    </>
  );
}
