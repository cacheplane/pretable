"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { OPEN_DOCS_SEARCH_EVENT } from "../../../lib/docs/search-event";
import { GITHUB_URL, HEADER_LINKS } from "../chrome/site-links";
import { CloseIcon, GitHubIcon, MenuIcon } from "../ui/icons";
import { Logo } from "../ui/Logo";
import { useHydrated } from "../useHydrated";
import { useModalDialog } from "../useModalDialog";

/** The reader is in the docs already, so the site links leave that one out. */
const SITE_LINKS = HEADER_LINKS.filter(({ href }) => !href.startsWith("/docs"));

/**
 * The one menu on docs pages below 1024px: the site's links, then the docs
 * sections passed as children.
 */
export function DocsMobileDrawer({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const isHydrated = useHydrated();
  // The shell outlives the page, so Back and Forward would leave the drawer
  // open over the page they lead to.
  const pathname = usePathname();
  const [openedOn, setOpenedOn] = useState(pathname);
  if (openedOn !== pathname) {
    setOpenedOn(pathname);
    setOpen(false);
  }
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useModalDialog({
    open,
    onClose: close,
    dialogRef,
    returnFocusRef: triggerRef,
  });

  useEffect(() => {
    if (!open) return;
    // Search takes over from the drawer, and the sidebar from 1024px.
    const desktop = window.matchMedia?.("(min-width: 1024px)");
    window.addEventListener(OPEN_DOCS_SEARCH_EVENT, close);
    desktop?.addEventListener("change", close);
    return () => {
      window.removeEventListener(OPEN_DOCS_SEARCH_EVENT, close);
      desktop?.removeEventListener("change", close);
    };
  }, [open, close]);

  return (
    <>
      <button
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Menu"
        className="-ml-3 inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-pill px-3 text-caption font-semibold text-ink hover:bg-surface"
        // The button paints from the SSR markup, but `setOpen` is only attached
        // once this component hydrates; until then a press is accepted by the
        // browser and dropped. Publish that readiness so it is observable
        // instead of guessed at — same contract as the grid's
        // `data-pretable-hydrated`.
        data-hydrated={isHydrated ? "true" : "false"}
        onClick={() => setOpen(true)}
        ref={triggerRef}
        type="button"
      >
        <MenuIcon />
        Menu
      </button>
      {open
        ? createPortal(
            <div
              aria-label="Docs navigation"
              aria-modal="true"
              className="fixed inset-0 z-60"
              ref={dialogRef}
              role="dialog"
            >
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-ink/40"
                onClick={close}
              />
              <div
                className="relative flex h-full w-full max-w-[400px] flex-col bg-page"
                onClick={(event) => {
                  if ((event.target as Element).closest("a")) close();
                }}
              >
                <div className="flex h-header shrink-0 items-center border-b border-rule px-site-gutter">
                  <Link
                    className="inline-flex h-11 items-center rounded-input text-ink no-underline"
                    href="/"
                  >
                    <Logo />
                  </Link>
                  <a
                    aria-label="GitHub"
                    className="ml-auto inline-flex size-11 items-center justify-center rounded-pill text-ink hover:bg-surface"
                    href={GITHUB_URL}
                  >
                    <GitHubIcon />
                  </a>
                  <button
                    aria-label="Close"
                    className="-mr-3 inline-flex size-11 cursor-pointer items-center justify-center rounded-pill text-ink hover:bg-surface"
                    data-autofocus=""
                    onClick={close}
                    type="button"
                  >
                    <CloseIcon />
                  </button>
                </div>
                {/* Outside the scroller: the list opens at the current page, which
                    can be far down it. */}
                <nav
                  aria-label="Site"
                  className="shrink-0 border-b border-rule px-site-gutter"
                >
                  <ul className="-mx-3 flex h-12 items-center justify-between">
                    {SITE_LINKS.map(({ label, href }) => (
                      <li key={label}>
                        <Link
                          className="flex min-h-11 items-center rounded-input px-3 text-caption font-medium text-ink no-underline hover:bg-surface"
                          href={href}
                        >
                          {label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </nav>
                <div
                  className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-site-gutter pt-5 pb-10"
                  data-docs-scroller=""
                >
                  <div className="-mx-3">{children}</div>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
