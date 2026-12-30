"use client";

import { useSelectedLayoutSegment } from "next/navigation";
import type { ReactNode } from "react";

import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";

/**
 * The skip link's target. It has no tabindex: browsers continue the Tab order
 * from a fragment target without one, and Safari, which does not focus a clicked
 * button, would focus this instead and keep the grid's dialogs from returning
 * focus to a cell.
 */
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
      <div className="pt-header" id={SITE_CONTENT_ID}>
        {children}
      </div>
      <SiteFooter />
    </>
  );
}
