/**
 * Dispatched on `window` by any visible search trigger. DocsSearch listens and
 * opens the palette, so a trigger can live outside the docs shell.
 */
export const OPEN_DOCS_SEARCH_EVENT = "pretable:open-docs-search";

export function openDocsSearch(): void {
  window.dispatchEvent(new Event(OPEN_DOCS_SEARCH_EVENT));
}
