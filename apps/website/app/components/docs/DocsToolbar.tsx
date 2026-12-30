"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { docsNav } from "../../docs/_nav";
import { DocsSearchTrigger } from "./DocsSearch";

/**
 * Below 1024px: the docs menu, where the reader is, and search, in one row
 * under the header. The menu button stays in the DOM at every width, because
 * e2e/helpers.ts reads its `data-hydrated`.
 */
export function DocsToolbar({ menu }: { menu: ReactNode }) {
  const pathname = usePathname();
  const section = docsNav.find(({ items }) =>
    items.some(({ href }) => href === pathname),
  );
  const page = section?.items.find(({ href }) => href === pathname);

  return (
    <div
      className="sticky top-header z-30 flex h-(--docs-toolbar-h) items-center gap-2 border-b border-rule bg-page px-site-gutter lg:hidden"
      data-docs-toolbar=""
    >
      {menu}
      <p className="min-w-0 flex-1 truncate text-caption text-muted">
        {section && page ? (
          <>
            {section.title} <span aria-hidden="true">/</span>{" "}
            <span className="font-medium text-ink">{page.title}</span>
          </>
        ) : null}
      </p>
      <DocsSearchTrigger compact />
    </div>
  );
}
