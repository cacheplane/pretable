import type { ReactNode } from "react";

import type { DocsHeading } from "../../../../lib/docs/extract-headings";

/**
 * Wraps an API reference page: an index of its top-level sections below 1280px,
 * where DocsTOC has no column, then the page. `data-api-reference` switches on the property-table presentation in
 * docs-content.css.
 */
export function ApiReference({
  headings,
  children,
}: {
  headings: readonly DocsHeading[];
  children: ReactNode;
}) {
  const sections = headings.filter(({ depth }) => depth === 2);
  return (
    <div data-api-reference="">
      {sections.length > 1 ? (
        <nav
          aria-label="Reference sections"
          className="my-6 rounded-docs-card bg-surface p-4 md:p-6 xl:hidden"
        >
          <p className="px-2 text-ui font-semibold text-ink">
            In this reference
          </p>
          <ul className="mt-2 grid gap-x-4 sm:grid-cols-2">
            {sections.map(({ slug, text }) => (
              <li className="min-w-0" key={slug}>
                <a
                  className="flex min-h-11 items-center rounded-input px-2 py-1 text-ui text-secondary transition-colors duration-150 wrap-anywhere hover:bg-surface-hover hover:text-ink lg:min-h-9"
                  href={`#${slug}`}
                >
                  {text}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
      {children}
    </div>
  );
}
