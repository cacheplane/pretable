import Link from "next/link";

import type { PrevNext } from "../../../lib/docs/prev-next";
import { cx } from "../ui/cx";
import { Arrow } from "../ui/icons";

const CARD =
  "flex min-w-0 flex-col gap-1 rounded-docs-card bg-surface p-5 text-ink no-underline transition-colors duration-150 hover:bg-surface-hover";
const LABEL = "flex items-center gap-1.5 text-caption text-muted";
const TITLE = "text-ui font-semibold wrap-anywhere";

export function DocsPrevNext({ prev, next }: PrevNext) {
  if (!prev && !next) return null;
  return (
    <nav
      aria-label="Page navigation"
      className="mt-16 grid gap-card-gap sm:grid-cols-2"
    >
      {prev ? (
        <Link className={CARD} href={prev.href}>
          <span className={LABEL}>
            <Arrow className="rotate-180" size={16} />
            Previous
          </span>
          <span className={TITLE}>{prev.title}</span>
        </Link>
      ) : null}
      {next ? (
        <Link
          className={cx(CARD, "sm:col-start-2 sm:items-end sm:text-right")}
          href={next.href}
        >
          <span className={LABEL}>
            Next
            <Arrow size={16} />
          </span>
          <span className={TITLE}>{next.title}</span>
        </Link>
      ) : null}
    </nav>
  );
}
