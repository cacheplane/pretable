import type { ReactNode } from "react";

import { DocsMobileDrawer } from "./DocsMobileDrawer";
import { DocsSearch, DocsSearchTrigger } from "./DocsSearch";
import { DocsToolbar } from "./DocsToolbar";

/**
 * The frame every docs page sits in. From 1024px: a surface sidebar beside the
 * page. Below that: one sticky toolbar with the menu, the current page and
 * search. styles/docs-shell.css keys off `data-docs-shell`.
 */
export function DocsShell({
  sidebar,
  children,
}: {
  sidebar: ReactNode;
  children: ReactNode;
}) {
  return (
    <div data-docs-shell="">
      <DocsSearch />
      <DocsToolbar menu={<DocsMobileDrawer>{sidebar}</DocsMobileDrawer>} />
      <div className="lg:grid lg:grid-cols-[var(--docs-sidebar-w)_minmax(0,1fr)]">
        <aside className="hidden bg-surface lg:block" data-docs-sidebar="">
          <div className="sticky top-header flex h-[calc(100dvh-var(--header-h))] flex-col">
            {/* 20px here plus 12px in each row puts the text on the header's
                32px edge. */}
            <div className="border-b border-rule px-5 pt-7 pb-5">
              <DocsSearchTrigger />
            </div>
            <div
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-5 pb-10"
              data-docs-scroller=""
              // Firefox gives a box that scrolls a tab stop of its own. The
              // links inside are the stops, here and in the contents.
              tabIndex={-1}
            >
              {sidebar}
            </div>
          </div>
        </aside>
        {children}
      </div>
    </div>
  );
}

/**
 * One docs page: the article, and its table of contents from 1280px.
 *
 * Between 1024 and 1280px the gap after the sidebar is 24px, not the gutter's
 * 32: at 1024px that makes the article 704px wide, and the pivot example on
 * /docs/grid/grouping needs 702 to fit without scrolling sideways.
 */
export function DocsArticle({
  toc,
  children,
}: {
  toc: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid px-site-gutter lg:pl-6 xl:grid-cols-[minmax(0,var(--docs-article-w))_var(--docs-toc-w)] xl:justify-center xl:gap-x-12 xl:pl-site-gutter">
      <main className="min-w-0 pt-8 pb-section lg:pt-10">
        <article className="mx-auto max-w-(--docs-article-w)">
          {children}
        </article>
      </main>
      <aside className="hidden xl:block">
        <div
          className="sticky top-header max-h-[calc(100dvh-var(--header-h))] overflow-y-auto overscroll-contain pt-10 pb-10"
          data-docs-scroller=""
          tabIndex={-1}
        >
          {toc}
        </div>
      </aside>
    </div>
  );
}
