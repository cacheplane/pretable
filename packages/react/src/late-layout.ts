/** Transitions that only move or repaint a box never change its row's height. */
const PAINT_ONLY =
  /color|shadow|opacity|outline|filter|visibility|^(top|left|right|bottom|inset|translate|rotate|scale|transform)/;

/**
 * Reports layout that changes after the commit that was measured.
 *
 * Row heights are read synchronously, right after React commits. Two things
 * move the content later without changing anything the grid rendered:
 *
 * - A transition. A width with even a 0.01ms transition (the usual
 *   reduced-motion reset gives every element one) still reads as its old value
 *   when the measurement runs, so wrapped text is measured at the old width.
 * - A web font that finishes loading, which can change every line.
 *
 * `onRows` gets the elements whose transitions ended, once per frame; `onFonts`
 * means any height measured so far may be stale.
 */
export function observeLateLayout(
  viewport: HTMLElement,
  onRows: (targets: Set<Element>) => void,
  onFonts: () => void,
): () => void {
  const targets = new Set<Element>();
  let frame = 0;
  const settled = (event: TransitionEvent) => {
    const target = event.target;
    if (!(target instanceof Element) || PAINT_ONLY.test(event.propertyName))
      return;
    // The grid sets these heights itself, from the measurement.
    if (
      event.propertyName === "height" &&
      target.matches("[data-pretable-row], [data-pretable-cell]")
    )
      return;
    if (!target.closest("[data-pretable-row]")) return;
    targets.add(target);
    // A resized column ends one transition per cell, all in one frame.
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      const batch = new Set(targets);
      targets.clear();
      onRows(batch);
    });
  };
  // jsdom has no FontFaceSet. WebKit has one but never fires `loadingdone` for
  // a CSS font, so this waits on `ready`, which every load replaces.
  const fonts = viewport.ownerDocument.fonts as FontFaceSet | undefined;
  let stopped = false;
  let awaited: Promise<unknown> | undefined;
  const loading = () => {
    if (!fonts || awaited === fonts.ready) return;
    const ready = (awaited = fonts.ready);
    void ready.then(() => {
      if (!stopped) onFonts();
    });
  };
  if (fonts?.status === "loading") loading();
  viewport.addEventListener("transitionend", settled);
  viewport.addEventListener("transitioncancel", settled);
  fonts?.addEventListener("loading", loading);
  return () => {
    stopped = true;
    if (frame) cancelAnimationFrame(frame);
    viewport.removeEventListener("transitionend", settled);
    viewport.removeEventListener("transitioncancel", settled);
    fonts?.removeEventListener("loading", loading);
  };
}
