import type { ReactNode } from "react";

import { cx } from "./cx";
import { SmartLink } from "./SmartLink";

export interface Fact {
  title: string;
  detail: ReactNode;
  /** Makes the title a link. */
  href?: string;
}

export interface FactsListProps {
  items: readonly Fact[];
  className?: string;
}

/**
 * Three columns of hairline rows: a bold title and a muted line. The site's
 * alternative to icon-topped feature cards. Two columns from 640px, one below.
 */
export function FactsList({ items, className }: FactsListProps) {
  return (
    <ul
      className={cx(
        "grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3",
        className,
      )}
    >
      {items.map(({ title, detail, href }) => (
        <li className="min-w-0 border-t border-rule pt-3.5" key={title}>
          {href ? (
            <SmartLink
              className="relative inline-block rounded-input font-semibold text-ink underline decoration-rule-strong underline-offset-[3px] before:absolute before:-inset-x-1 before:-inset-y-2.5 hover:text-accent-strong hover:decoration-current"
              href={href}
            >
              {title}
            </SmartLink>
          ) : (
            <p className="font-semibold">{title}</p>
          )}
          <p className="mt-1 text-ui text-pretty text-muted">{detail}</p>
        </li>
      ))}
    </ul>
  );
}
