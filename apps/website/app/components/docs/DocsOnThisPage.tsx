import type { DocsHeading } from "../../../lib/docs/extract-headings";
import { cx } from "../ui/cx";
import { Chevron } from "../ui/icons";

/**
 * The page's sections, folded away, below 1280px where DocsTOC has no column.
 * A native disclosure, so it works before the page hydrates.
 */
export function DocsOnThisPage({
  headings,
}: {
  headings: readonly DocsHeading[];
}) {
  if (headings.length < 2) return null;
  return (
    <details className="group mb-8 rounded-code bg-surface xl:hidden">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 rounded-code px-4 text-caption font-semibold text-ink transition-colors duration-150 hover:bg-surface-hover md:px-6 [&::-webkit-details-marker]:hidden">
        On this page
        <Chevron
          className="shrink-0 text-muted transition-transform duration-150 group-open:rotate-180"
          direction="down"
          size={18}
        />
      </summary>
      <nav aria-label="On this page" className="px-2 pt-1 pb-3 md:px-4">
        <ul>
          {headings.map(({ depth, slug, text }) => (
            <li key={slug}>
              <a
                className={cx(
                  "flex min-h-11 items-center rounded-input py-1 pr-2 text-caption text-secondary no-underline transition-colors duration-150 wrap-anywhere hover:bg-surface-hover hover:text-ink lg:min-h-9",
                  depth === 3 ? "pl-6" : "pl-2",
                )}
                href={`#${slug}`}
              >
                {text}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </details>
  );
}
