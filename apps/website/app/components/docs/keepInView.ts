/**
 * Centres `el` in its `[data-docs-scroller]` when it is outside the visible
 * part. Unlike scrollIntoView, this never moves the page.
 */
export function keepInView(el: Element | null | undefined): void {
  const scroller = el?.closest("[data-docs-scroller]");
  if (!el || !scroller) return;
  const item = el.getBoundingClientRect();
  const box = scroller.getBoundingClientRect();
  if (item.top >= box.top && item.bottom <= box.bottom) return;
  scroller.scrollTop += item.top + item.height / 2 - (box.top + box.height / 2);
}
