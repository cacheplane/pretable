"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef } from "react";

import { docsNav } from "../../docs/_nav";
import { cx } from "../ui/cx";
import { keepInView } from "./keepInView";

/**
 * The docs section list. The desktop sidebar and the drawer both render it.
 * Rows are 44px in the drawer (below 1024px) and 36px in the sidebar.
 */
export function DocsSidebar() {
  const pathname = usePathname();
  const id = useId();
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    keepInView(navRef.current?.querySelector('[aria-current="page"]'));
  }, [pathname]);

  return (
    <nav aria-label="Docs sections" ref={navRef}>
      {docsNav.map((group, index) => (
        <div className="pt-7 first:pt-0" key={group.title}>
          <p
            className="px-3 pb-1.5 text-caption font-semibold text-ink"
            id={`${id}-${index}`}
          >
            {group.title}
          </p>
          <ul aria-labelledby={`${id}-${index}`}>
            {group.items.map((item) => {
              const active = pathname === item.href;
              return (
                <li key={item.href}>
                  <Link
                    aria-current={active ? "page" : undefined}
                    className={cx(
                      "flex min-h-11 items-center rounded-input px-3 text-caption no-underline transition-colors duration-150 focus-visible:-outline-offset-2 lg:min-h-9",
                      active
                        ? "docs-current bg-accent-tint font-semibold text-ink"
                        : "text-secondary hover:bg-surface-hover hover:text-ink",
                    )}
                    href={item.href}
                  >
                    {item.title}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
