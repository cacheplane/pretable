import { cellContentRange } from "../row-height";
import { fillHitBox, type FillRect } from "./fill-handle";
import type { FillView } from "./fill-drag";

export function bodyRect(grid: HTMLElement, view: FillView) {
  const bounds = grid.getBoundingClientRect();
  const left = bounds.left + grid.clientLeft;
  const top = bounds.top + grid.clientTop;
  return {
    left,
    top: top + view.headerHeight,
    right: left + (grid.clientWidth || bounds.width),
    bottom: top + (grid.clientHeight || bounds.height),
  };
}

function intersects(box: FillRect, rect: DOMRect) {
  return (
    rect.left < box.right &&
    rect.right > box.left &&
    rect.top < box.bottom &&
    rect.bottom > box.top
  );
}

// Inspect only the rendered cell. Custom content and aligned values can
// extend into a corner regardless of the column's declared width.
function occupied(cell: HTMLElement, box: FillRect) {
  const range = cellContentRange(cell);
  if (!range.getClientRects) return false;
  return Array.from(range.getClientRects()).some((rect) =>
    intersects(box, rect),
  );
}

export function available(
  cell: HTMLElement,
  grid: HTMLElement,
  view: FillView,
) {
  if (cell.ownerDocument.activeElement !== cell) return false;
  const body = bodyRect(grid, view);
  if (cell.dataset.pretablePinned !== "left") body.left += view.pinnedLeftWidth;
  if (cell.dataset.pretablePinned !== "right")
    body.right -= view.pinnedRightWidth;
  const rtl = getComputedStyle(cell).direction === "rtl";
  const box = fillHitBox(cell.getBoundingClientRect(), body, rtl);
  if (!box) return false;
  for (const control of cell.querySelectorAll(
    'a[href],button,select,input,textarea,summary,[tabindex],[contenteditable],[role="button"],[role="link"],[role="checkbox"]',
  )) {
    if (intersects(box, control.getBoundingClientRect())) return false;
  }
  const left = rtl ? box.left : box.right - 13;
  const corner = {
    left,
    right: left + 13,
    top: box.bottom - 13,
    bottom: box.bottom,
  };
  return !occupied(cell, corner);
}

function free(grid: HTMLElement, box: FillRect, header = false) {
  const y = (box.top + box.bottom) / 2;
  const hit = (x: number) => grid.ownerDocument.elementFromPoint(x, y);
  const a = hit(box.left),
    b = hit(box.right);
  if (!a || !grid.contains(a) || a !== b) return false;
  const bounds = a.getBoundingClientRect();
  if (
    box.left < bounds.left ||
    box.right > bounds.right ||
    box.top < bounds.top ||
    box.bottom > bounds.bottom + (header ? 1 : 0)
  )
    return false;
  if (!header && a.hasAttribute("data-pretable-row")) return true;
  return (
    a instanceof HTMLElement &&
    a.hasAttribute(
      header ? "data-pretable-header-cell" : "data-pretable-cell",
    ) &&
    !occupied(a, box)
  );
}

// Try the two adjacent spaces. If neither fits, use the toolbar over
// the disabled range actions. No cell, header or footer value is covered.
export function placeFeedback(
  grid: HTMLElement,
  node: HTMLElement,
  body: FillRect,
  cell?: HTMLElement,
) {
  node.style.paddingBlock = "";
  const tools = node.parentElement!;
  const bar = tools.getBoundingClientRect();
  const width = node.offsetWidth,
    height = node.offsetHeight;
  const target = cell?.getBoundingClientRect();
  if (
    target &&
    Math.min(body.bottom, target.bottom) - Math.max(body.top, target.top) >=
      height
  ) {
    const top = Math.max(
      body.top,
      Math.min(body.bottom - height, target.top + (target.height - height) / 2),
    );
    for (const left of [target.right + 8, target.left - width - 8]) {
      if (
        left < body.left ||
        left + width > body.right ||
        top + height > body.bottom
      )
        continue;
      if (
        free(grid, { left, top, right: left + width, bottom: top + height })
      ) {
        node.style.left = left - bar.left + "px";
        node.style.top = top - bar.top + "px";
        node.removeAttribute("data-pretable-fill-status");
        return;
      }
    }
  }
  const pair =
    tools
      .querySelector("[data-pretable-range-pair]")
      ?.getBoundingClientRect() ?? bar;
  const toolbarTop = pair.top + (pair.height - height) / 2;
  const viewportTop =
    grid.ownerDocument.defaultView?.visualViewport?.offsetTop ?? 0;
  // Leave a pixel at the viewport edge for fractional line box rounding.
  const top = viewportTop + 1;
  // At high zoom the toolbar can scroll above a sliver of header.
  // Borrow only the blank space before the first visible data value.
  if (
    toolbarTop < viewportTop &&
    grid.getBoundingClientRect().top <= viewportTop &&
    body.top > top &&
    width <= body.right - body.left
  ) {
    const left = (body.left + body.right - width) / 2;
    node.style.paddingBlock = "0px";
    const bottom = top + node.offsetHeight;
    const right = left + width;
    if (
      free(
        grid,
        { left, top, right, bottom: Math.min(body.top, bottom) },
        true,
      ) &&
      (bottom <= body.top || free(grid, { left, top: body.top, right, bottom }))
    ) {
      node.style.left = left - bar.left + "px";
      node.style.top = top - bar.top + "px";
      node.removeAttribute("data-pretable-fill-status");
      return;
    }
    node.style.paddingBlock = "";
  }
  node.style.left =
    Math.max(
      0,
      Math.min(
        bar.width - width,
        pair.left - bar.left + (pair.width - width) / 2,
      ),
    ) + "px";
  node.style.top = toolbarTop - bar.top + "px";
  node.setAttribute("data-pretable-fill-status", "");
}
