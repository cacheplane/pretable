"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { openDocsSearch } from "../../../lib/docs/search-event";
import { Button } from "../ui/Button";
import { cx } from "../ui/cx";
import { GitHubIcon, SearchIcon } from "../ui/icons";
import { Logo } from "../ui/Logo";
import {
  GET_STARTED,
  GITHUB_URL,
  HEADER_LINKS,
  isActiveLink,
} from "./site-links";
import { SiteMenu } from "./SiteMenu";

/**
 * Fixed, opaque, `--header-h` tall including its 1px rule. The row lines up
 * with the page container, except on docs routes, where it is full-bleed.
 */
export function SiteHeader() {
  const pathname = usePathname();
  const isDocs = isActiveLink("/docs", pathname);

  return (
    <header className="fixed inset-x-0 top-0 z-40 h-header border-b border-rule bg-page">
      <div
        className={cx(
          "mx-auto flex h-full w-full items-center gap-2 px-site-gutter lg:gap-6",
          !isDocs && "max-w-site",
        )}
        data-header-row=""
      >
        <Link
          className="inline-flex h-11 shrink-0 items-center rounded-input text-ink no-underline"
          href="/"
        >
          <Logo />
        </Link>

        <nav aria-label="Site" className="hidden lg:block">
          <ul className="flex items-center gap-1">
            {HEADER_LINKS.map(({ label, href }) => {
              const active = isActiveLink(href, pathname);
              return (
                <li key={label}>
                  <Link
                    aria-current={active ? "page" : undefined}
                    className={cx(
                      "inline-flex h-9 items-center rounded-pill px-3.5 text-ui font-medium no-underline transition-colors duration-150",
                      active
                        ? "bg-accent-tint text-ink"
                        : "text-muted hover:bg-surface hover:text-ink",
                    )}
                    href={href}
                  >
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="ml-auto flex items-center gap-1 lg:gap-2">
          {isDocs ? (
            <button
              aria-keyshortcuts="Meta+K Control+K"
              className="inline-flex size-11 cursor-pointer items-center justify-center gap-2 rounded-pill text-ui text-muted transition-colors duration-150 hover:bg-surface-hover hover:text-ink lg:h-9 lg:w-auto lg:bg-surface lg:px-4"
              onClick={openDocsSearch}
              type="button"
            >
              <SearchIcon size={18} />
              <span className="sr-only lg:not-sr-only">Search docs</span>
              <kbd
                aria-hidden="true"
                className="hidden font-sans text-caption lg:inline"
              >
                ⌘K
              </kbd>
            </button>
          ) : null}
          <a
            className="hidden h-9 items-center gap-2 rounded-pill px-3.5 text-ui font-medium text-muted no-underline transition-colors duration-150 hover:bg-surface hover:text-ink lg:inline-flex"
            href={GITHUB_URL}
          >
            <GitHubIcon size={18} />
            GitHub
          </a>
          <Button href={GET_STARTED.href}>{GET_STARTED.label}</Button>
          <SiteMenu pathname={pathname} />
        </div>
      </div>
    </header>
  );
}
