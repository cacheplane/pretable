import { DEFAULT_ROW_HEIGHT } from "./rendering";

function parsePxLength(value: string | null | undefined): number {
  if (!value) {
    return 0;
  }
  const parsed = parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

// The absolute fill target is always the last child. Including it in
// intrinsic measurements would feed the stretched row height back into
// layout. Its stable marker survives visibility changes during a gesture.
export function cellContentRange(cell: HTMLElement) {
  const range = cell.ownerDocument.createRange();
  range.selectNodeContents(cell);
  const corner = cell.lastElementChild;
  if (corner?.hasAttribute("data-pretable-fill-corner"))
    range.setEndBefore(corner);
  return range;
}

/**
 * Intrinsic content height of a single cell — the height the cell needs to show
 * its content without clipping, independent of the cell's currently applied box
 * height.
 *
 * Cells flex-stretch to the row height (`height: 100%`), so `cell.scrollHeight`
 * reports the *applied* row height rather than the content's natural height.
 * Feeding that back into the row-height calc creates a measurement loop: under
 * frequent re-renders (e.g. streaming updates) the row height never settles and
 * visibly drifts. Worse, a flex container does not grow `scrollHeight` to cover
 * an overflowing flex item, so wrapped multi-line content is also under-measured
 * and clipped.
 *
 * A DOM `Range` over the cell's contents measures the rendered content extent
 * (text nodes and elements alike) rather than the stretched box. We add the
 * cell's own vertical padding/border to recover the padding-box height that
 * `scrollHeight` used to (correctly) include.
 *
 * The Range alone is NOT idempotent: a child that fills the cell (an editor, a
 * renderer with `height: 100%`) reports the applied height through it. See
 * {@link measureUnstretchedCellHeights}.
 *
 * jsdom has no layout engine, so `getBoundingClientRect()` returns zero there;
 * we fall back to `scrollHeight` so non-DOM unit tests keep their behavior.
 */
function measureCellContentHeight(cell: HTMLElement): number {
  // jsdom has no layout engine — every element reports a zero-size box. There we
  // keep the original scrollHeight-based measurement so the non-DOM unit tests
  // hold. (A real browser always gives the cell a non-zero width.)
  const cellRect = cell.getBoundingClientRect();
  if (cellRect.width <= 0 && cellRect.height <= 0) {
    return cell.scrollHeight;
  }

  const style = getComputedStyle(cell);
  const padding =
    parsePxLength(style.paddingTop) + parsePxLength(style.paddingBottom);
  const border =
    parsePxLength(style.borderTopWidth) +
    parsePxLength(style.borderBottomWidth);

  // Measure the content extent with a Range. We must NOT
  // read `scrollHeight` here: a cell stretches to the row height (height:100%),
  // so its scrollHeight reports the applied row height back and feeds into a
  // measurement loop that, under frequent re-renders, never settles. An empty
  // cell legitimately measures 0; the row-level MIN clamp covers that.
  let content = 0;
  try {
    const rect = cellContentRange(cell).getBoundingClientRect();
    content = rect ? rect.height : 0;
  } catch {
    content = 0;
  }
  if (!Number.isFinite(content) || content < 0) {
    content = 0;
  }

  return content + padding + border;
}

/**
 * Cell heights with nothing for their contents to stretch to.
 *
 * A child that fills its cell makes the content extent equal the APPLIED
 * height. If its text then paints even a fraction of a pixel past the box (a
 * line height shorter than the font's glyphs, or an engine rounding
 * `line-height: normal`), the extent is always the applied height plus that
 * overflow. Each measurement grows the row, each growth changes the applied
 * height, and the page hangs. Which fonts trigger it is up to the consumer, so
 * the applied height has to come out of the answer entirely.
 *
 * `height: auto` gives percentage heights and flex growth nothing definite to
 * resolve against. `align-self` is for pinned cells: they are in-flow items of
 * the row's flex box, which would otherwise stretch them straight back.
 */
function measureUnstretchedCellHeights(cells: HTMLElement[]): number[] {
  // The trial layout must start no transition, in a cell or in what fills it.
  // One would hold the old size through the measurement, and its end would ask
  // for the next measurement, without end (see observeLateLayout).
  const elements = cells.flatMap((cell) => [
    cell,
    ...cell.querySelectorAll<HTMLElement | SVGElement>("*"),
  ]);
  const styles = elements.map((element) =>
    element.hasAttribute("style") ? element.style.cssText : null,
  );
  const restore = (index: number) => {
    const element = elements[index]!;
    element.style.cssText = styles[index] ?? "";
    if (styles[index] === null) element.removeAttribute("style");
  };
  const still = (element: HTMLElement | SVGElement) =>
    element.style.setProperty("transition", "none", "important");
  try {
    elements.forEach(still);
    for (const cell of cells) {
      cell.style.setProperty("height", "auto", "important");
      cell.style.setProperty("align-self", "flex-start", "important");
    }
    return cells.map(measureCellContentHeight);
  } finally {
    // The sizes have to be back, in a style pass of their own, before
    // transitions are, or going back would start the same ones.
    elements.forEach((element, index) => {
      restore(index);
      still(element);
    });
    cells[0]?.getBoundingClientRect();
    elements.forEach((_, index) => restore(index));
  }
}

/**
 * DOM measurement helper used internally by the surface's row-height accounting. Not part of the user-facing API.
 *
 * `minRowHeight` is the active theme's `--pretable-row-height` for the current
 * density tier, resolved by the caller — the surface reads it once per render
 * through the same store that drives density, rather than every row doing its
 * own `getComputedStyle` on the document element.
 *
 * It defaults to {@link DEFAULT_ROW_HEIGHT} for the no-theme case only. Passing
 * a constant here is what made three of the nine shipped density tiers
 * unreachable: Excel's rows are 20/24/32px and both other themes are 40 at
 * compact, so a 44 floor simply won.
 *
 * @internal
 */
export function measureRenderedRowHeight(
  row: HTMLElement,
  minRowHeight: number = DEFAULT_ROW_HEIGHT,
) {
  const style = getComputedStyle(row);
  const verticalPadding =
    parsePxLength(style.paddingTop) + parsePxLength(style.paddingBottom);
  const borderHeight = parsePxLength(style.borderBottomWidth);
  // Every cell, unconditionally. This used to measure only
  // `[data-pretable-wrap="true"]` cells whenever the row had any, falling back
  // to all cells only when it had none. That was an optimisation and it was
  // wrong: any TALLER non-wrap cell in a row that also carried a wrap column
  // was excluded from the max and silently clipped — a two-line presentation
  // (a signed delta over its percentage, say) rendered at single-line height.
  // jsdom has no layout engine, so the clipping was invisible to unit tests and
  // only ever showed in a browser. `Math.max` over every cell is the correct
  // definition of a row's content height, and the cells are already being
  // walked, so the narrower query bought nothing.
  const measuredCells = [
    ...row.querySelectorAll<HTMLElement>("[data-pretable-cell]"),
  ];
  const heights = measuredCells.map(measureCellContentHeight);
  const toRowHeight = (cellHeights: number[]) =>
    Math.max(
      minRowHeight,
      Math.ceil(
        Math.max(0, ...cellHeights.filter(Number.isFinite)) +
          verticalPadding +
          borderHeight,
      ),
    );
  const measured = toRowHeight(heights);

  // Every surface writes the applied height inline.
  const applied = parsePxLength(row.style.height);
  if (!(applied > 0) || measured < applied) return measured;
  if (measured === applied && applied <= minRowHeight) return measured;
  // The row would keep its height or grow. If a cell that says so is filled by
  // an element, it may only be repeating the applied height, so it is measured
  // again with nothing to fill. Text has the same height in any box, and
  // contents that stop short of the row are not filling it: neither pays for
  // the second layout.
  const suspects = measuredCells.flatMap((cell, index) =>
    cell.childElementCount > 0 &&
    heights[index]! + verticalPadding + borderHeight > applied - 0.05
      ? [index]
      : [],
  );
  if (suspects.length === 0) return measured;
  const unstretched = measureUnstretchedCellHeights(
    suspects.map((index) => measuredCells[index]!),
  );
  suspects.forEach((index, position) => {
    heights[index] = unstretched[position]!;
  });
  const settled = toRowHeight(heights);
  // An open editor gives up room to its error, so it fits a row shorter than
  // its unstretched height. The row does not move under it.
  return row.querySelector("[data-pretable-edit-status]")
    ? Math.max(applied, settled)
    : settled;
}
