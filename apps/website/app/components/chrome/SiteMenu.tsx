"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "../ui/Button";
import { cx } from "../ui/cx";
import { CloseIcon, GitHubIcon, MenuIcon } from "../ui/icons";
import { Logo } from "../ui/Logo";
import { useHydrated } from "../useHydrated";
import {
  GET_STARTED,
  GITHUB_URL,
  HEADER_LINKS,
  isActiveLink,
} from "./site-links";

const FOCUSABLE = "a[href], button:not([disabled])";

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
  const hydrated = useHydrated();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    const trigger = triggerRef.current;
    if (!dialog) return;

    const close = () => setOpen(false);
    const controls = () => [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];

    // Everything else in <body> is unreachable while the dialog is up.
    const background = [...document.body.children].filter(
      (el): el is HTMLElement =>
        el instanceof HTMLElement && !el.contains(dialog) && !el.inert,
    );
    for (const el of background) el.inert = true;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab") return;
      const items = controls();
      const first = items[0];
      const last = items.at(-1);
      const inside = dialog.contains(document.activeElement);
      if (event.shiftKey) {
        if (!inside || document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        }
      } else if (!inside || document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKey);

    // The desktop navigation takes over at 1024px.
    const desktop = window.matchMedia?.("(min-width: 1024px)");
    desktop?.addEventListener("change", close);

    return () => {
      document.removeEventListener("keydown", onKey);
      desktop?.removeEventListener("change", close);
      document.body.style.overflow = overflow;
      for (const el of background) el.inert = false;
      trigger?.focus();
    };
  }, [open]);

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
                  onClick={() => setOpen(false)}
                >
                  <Logo />
                </Link>
                <button
                  aria-label="Close site navigation"
                  className="-mr-3 inline-flex size-11 cursor-pointer items-center justify-center rounded-pill text-ink hover:bg-surface"
                  data-autofocus=""
                  onClick={() => setOpen(false)}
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
                              "my-1 -ml-3 flex min-h-12 items-center rounded-menu px-3 text-card-title no-underline",
                              active
                                ? "bg-accent-tint text-ink"
                                : "text-ink hover:bg-surface",
                            )}
                            href={href}
                            onClick={() => setOpen(false)}
                          >
                            {label}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </nav>
                <div className="mt-6 grid gap-3 sm:flex">
                  <Button
                    href={GET_STARTED.href}
                    onClick={() => setOpen(false)}
                    size="lg"
                  >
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
