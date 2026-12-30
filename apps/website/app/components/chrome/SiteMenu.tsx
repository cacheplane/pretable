"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "../ui/Button";
import { cx } from "../ui/cx";
import { CloseIcon, GitHubIcon, MenuIcon } from "../ui/icons";
import { Logo } from "../ui/Logo";
import { useHydrated } from "../useHydrated";
import { useModalDialog } from "../useModalDialog";
import {
  GET_STARTED,
  GITHUB_URL,
  HEADER_LINKS,
  isActiveLink,
} from "./site-links";

/**
 * Site navigation below 1024px: a button and a full-screen dialog. The dialog
 * repeats the header row, with the close button where the open button was, so
 * the header appears to stay put.
 *
 * NAMING: the button is "Open site navigation", never "Menu". On docs pages the
 * docs drawer owns `button[aria-label="Menu"]`, and the e2e helpers find it
 * with both that selector and `getByRole("button", { name: /menu/i })`. A name
 * containing "menu" here would make the second one ambiguous.
 */
export function SiteMenu({ pathname }: { pathname: string | null }) {
  const [open, setOpen] = useState(false);
  // The browser's Back and Forward change the page without a click in here.
  const [openedOn, setOpenedOn] = useState(pathname);
  if (openedOn !== pathname) {
    setOpenedOn(pathname);
    setOpen(false);
  }
  const hydrated = useHydrated();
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
    // The desktop navigation takes over at 1024px.
    const desktop = window.matchMedia?.("(min-width: 1024px)");
    desktop?.addEventListener("change", close);
    return () => desktop?.removeEventListener("change", close);
  }, [open, close]);

  return (
    <>
      <button
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Open site navigation"
        className="-mr-3 inline-flex size-11 cursor-pointer items-center justify-center rounded-pill text-ink hover:bg-surface lg:hidden"
        data-hydrated={hydrated ? "true" : "false"}
        onClick={() => setOpen(true)}
        ref={triggerRef}
        type="button"
      >
        <MenuIcon />
      </button>
      {open
        ? createPortal(
            <div
              aria-label="Site navigation"
              aria-modal="true"
              className="fixed inset-0 z-60 flex flex-col bg-page"
              ref={dialogRef}
              role="dialog"
            >
              <div className="flex h-header shrink-0 items-center justify-between border-b border-rule px-site-gutter">
                <Link
                  className="inline-flex h-11 items-center rounded-input text-ink no-underline"
                  href="/"
                  onClick={close}
                >
                  <Logo />
                </Link>
                <button
                  aria-label="Close site navigation"
                  className="-mr-3 inline-flex size-11 cursor-pointer items-center justify-center rounded-pill text-ink hover:bg-surface"
                  data-autofocus=""
                  onClick={close}
                  type="button"
                >
                  <CloseIcon />
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-site-gutter py-4">
                <nav aria-label="Site">
                  <ul>
                    {HEADER_LINKS.map(({ label, href }) => {
                      const active = isActiveLink(href, pathname);
                      return (
                        <li className="border-b border-rule" key={label}>
                          <Link
                            aria-current={active ? "page" : undefined}
                            className={cx(
                              "-mx-3 my-1 flex min-h-12 items-center rounded-menu px-3 text-card-title no-underline",
                              active
                                ? "bg-accent-tint font-semibold text-ink"
                                : "font-medium text-secondary hover:bg-surface hover:text-ink",
                            )}
                            href={href}
                            onClick={close}
                          >
                            {label}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </nav>
                <div className="mt-6 grid gap-3 sm:flex">
                  <Button href={GET_STARTED.href} onClick={close} size="lg">
                    {GET_STARTED.label}
                  </Button>
                  <Button href={GITHUB_URL} size="lg" variant="secondary">
                    <GitHubIcon size={18} />
                    GitHub
                  </Button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
