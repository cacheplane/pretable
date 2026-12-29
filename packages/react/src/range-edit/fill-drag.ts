import type {
  PretableRowId as Id,
  PretableVisibleRowRef,
} from "@pretable/core";
import {
  draggedDown,
  fillEndpoint,
  fillScrollStep,
  insideBody,
  type FillRect,
} from "./fill-handle";
import { bodyRect, placeFeedback } from "./fill-geometry";
import type { useRangeEdit } from "./use-range-edit";

type Range = ReturnType<typeof useRangeEdit<object>>;
type Press = NonNullable<ReturnType<Range["beginFillHandle"]>>;
export interface FillView {
  rows: readonly {
    id: string;
    rowIndex: number;
    ref: PretableVisibleRowRef<Id>;
  }[];
  sourceCell: () => HTMLElement | null;
  cell: (key: string) => HTMLElement | undefined;
  snapshot: Parameters<typeof fillEndpoint>[1];
  headerHeight: number;
  pinnedLeftWidth: number;
  pinnedRightWidth: number;
  reveal: () => void;
  announce: (message: string) => void;
  range: Pick<Range, "beginFillHandle" | "fillLabel" | "handleSource">;
}

// Read the current hit even when a stationary pointer's original target
// was recycled. The DOM contributes a layout index, never the row ID.
function hit(
  grid: HTMLElement,
  view: FillView,
  body: FillRect,
  x: number,
  y: number,
) {
  if (!insideBody(body, x, y)) return;
  const node = grid.ownerDocument.elementFromPoint(x, y);
  if (node?.closest("[data-pretable-scroll-viewport]") !== grid) return;
  const element = node.closest<HTMLElement>("[data-pretable-row-index]");
  if (!element || !grid.contains(element)) return;
  const index = Number(element.dataset.pretableRowIndex);
  const offset = index - (view.rows[0]?.rowIndex ?? 0);
  const row = view.rows[offset];
  if (row?.rowIndex === index) return { row, offset };
}

function paint(
  view: FillView,
  source: Press["source"],
  end: number,
  body: FillRect,
) {
  const marked: HTMLElement[] = [];
  let next: HTMLElement | undefined;
  for (let i = end; i >= 0; i--) {
    const row = view.rows[i]!;
    if (row.ref.kind !== "data") {
      next = undefined;
      continue;
    }
    if (row.ref.rowId === source.rowId) break;
    const cell = view.cell(row.id + "::" + source.columnId);
    if (!cell) break;
    const rect = cell.getBoundingClientRect();
    if (rect.bottom <= body.top) break;
    const previous = view.rows[i - 1]?.ref;
    const start =
      !previous || previous.kind !== "data" || previous.rowId === source.rowId;
    cell.dataset.pretableFillPreview = start
      ? next
        ? "start"
        : "single"
      : next
        ? "middle"
        : "end";
    marked.push(cell);
    next = cell;
  }
  return marked;
}

type Reason =
  "handleInvalid" | "handleCancelled" | "handleLimit" | "handleWholeTable";

// This controller owns only transient DOM feedback. It outlives the row
// that received the press and never updates the grid during pointer moves.
export function trackFill(
  grid: HTMLElement,
  feedback: HTMLElement,
  press: Press,
  start: PointerEvent,
  read: () => FillView,
  consume: (id: number) => void,
  done: () => void,
) {
  const doc = grid.ownerDocument;
  const win = doc.defaultView!;
  const { source } = press;
  const initial = read();
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  let pointer = start;
  let moved = false;
  let last = performance.now();
  let frame = 0;
  let marked: HTMLElement[] = [];
  let paintedRow: FillView["rows"][number] | undefined;
  let paintedView: FillView | undefined;
  let text = "";
  let remainder = 0;
  function clear() {
    for (const cell of marked)
      cell.removeAttribute("data-pretable-fill-preview");
    marked = [];
    paintedRow = undefined;
  }
  function stop() {
    controller.abort();
    win.cancelAnimationFrame(frame);
    clear();
    feedback.textContent = "";
    feedback.hidden = true;
    grid.removeAttribute("data-pretable-filling");
    done();
  }
  function cancel(reason?: Reason) {
    stop();
    const current = press.isCurrent();
    press.cancel();
    if (reason && current) {
      read().reveal();
      read().announce(read().range.fillLabel({ part: reason }));
    }
  }
  function current() {
    const view = read();
    return (
      (doc.activeElement === grid || doc.activeElement === view.sourceCell()) &&
      view.range.handleSource &&
      initial.headerHeight === view.headerHeight &&
      press.isCurrent()
    );
  }
  function resolve(up: boolean, elapsed: number) {
    if (!current()) return cancel();
    const { clientX: x, clientY: y } = pointer;
    moved ||= draggedDown(start.clientY, y);
    if (!moved) {
      if (up) cancel();
      return;
    }
    const view = read();
    const body = bodyRect(grid, view);
    const position = hit(grid, view, body, x, y);
    const ref = position?.row.ref;
    const end =
      ref?.kind === "data"
        ? fillEndpoint(source, view.snapshot, ref.rowId)
        : undefined;
    const reason =
      end === "limit"
        ? "handleLimit"
        : end === "wholeTable"
          ? "handleWholeTable"
          : "handleInvalid";
    if (up) {
      if (typeof end !== "object") return cancel(reason);
      stop();
      if (!press.drop(end.selection.ranges[0]!.end.rowId)) {
        view.reveal();
        view.announce(view.range.fillLabel({ part: "handleInvalid" }));
      }
      return;
    }
    const label = view.range.fillLabel;
    const sourceCell = view.sourceCell();
    const rect = sourceCell?.getBoundingClientRect();
    const offscreen =
      !rect ||
      rect.top < body.top ||
      rect.bottom > body.bottom ||
      rect.left < body.left ||
      rect.right > body.right;
    const valid = typeof end === "object";
    const row = valid ? position?.row : undefined;
    if (paintedRow !== row || paintedView !== view) {
      clear();
      if (row && position) marked = paint(view, source, position.offset, body);
      paintedRow = row;
      paintedView = view;
    }
    const message = valid
      ? label({
          part: "handleCount",
          count: end.count,
          row: offscreen
            ? label({
                part: "row",
                rowId: source.rowId,
                ordinal: source.rank + 1,
              })
            : undefined,
        })
      : label({ part: reason });
    if (text !== message) {
      feedback.textContent = text = message;
      feedback.hidden = false;
      grid.setAttribute("data-pretable-filling", "");
    }
    placeFeedback(grid, feedback, body, marked[0]);
    if (!position) return;
    const step = fillScrollStep(body, y, elapsed);
    const rank =
      ref?.kind === "data" ? view.snapshot.dataIndexOf(ref) : undefined;
    if (
      step < 0 &&
      (rank !== undefined
        ? rank <= source.rank
        : !!rect && rect.top >= body.top)
    )
      return;
    if (
      step > 0 &&
      (end === "limit" || rank === view.snapshot.visibleDataRowCount - 1)
    )
      return;
    if (step) {
      // Keep sub-pixel motion on scrollers which round scrollTop.
      const before = grid.scrollTop;
      grid.scrollTop = before + step + remainder;
      remainder = Math.max(
        -1,
        Math.min(1, before + step + remainder - grid.scrollTop),
      );
    }
  }
  function tick(now: number) {
    resolve(false, Math.min(34, now - last));
    last = now;
    if (!controller.signal.aborted) frame = win.requestAnimationFrame(tick);
  }
  const interrupted = () => cancel("handleCancelled");
  consume(start.pointerId);
  win.addEventListener(
    "pointerdown",
    (event) => {
      // A concurrent contact in this grid cancels the drag. Do not let
      // that same press seed a marquee or start a replacement fill.
      if (
        event.pointerId !== start.pointerId &&
        event.target instanceof Element &&
        event.target.closest("[data-pretable-scroll-viewport]") === grid
      ) {
        event.preventDefault();
        event.stopPropagation();
        consume(event.pointerId);
        interrupted();
      } else cancel();
    },
    options,
  );
  win.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerId !== start.pointerId) return;
      if (!(event.buttons & 1)) return interrupted();
      pointer = event;
    },
    options,
  );
  win.addEventListener(
    "pointerup",
    (event) => {
      if (event.pointerId !== start.pointerId) return;
      pointer = event;
      resolve(true, 0);
    },
    options,
  );
  win.addEventListener(
    "pointercancel",
    (event) => {
      if (event.pointerId === start.pointerId) interrupted();
    },
    options,
  );
  win.addEventListener(
    "lostpointercapture",
    (event) => {
      if (
        event.pointerId === start.pointerId &&
        event.target instanceof Element &&
        event.target.isConnected
      )
        interrupted();
    },
    options,
  );
  win.addEventListener("blur", interrupted, { signal: controller.signal });
  win.addEventListener(
    "focusin",
    (event) => {
      if (
        event.target !== grid &&
        !(
          event.target instanceof Element &&
          grid.contains(event.target) &&
          event.target.matches(
            '[data-pretable-cell][data-pretable-focused="true"]',
          )
        )
      )
        cancel();
    },
    options,
  );
  doc.addEventListener(
    "visibilitychange",
    () => {
      if (doc.hidden) interrupted();
    },
    options,
  );
  win.addEventListener(
    "keydown",
    (event) => {
      if (
        event.isComposing ||
        event.keyCode === 229 ||
        event.key !== "Escape" ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      interrupted();
    },
    options,
  );
  win.addEventListener(
    "selectstart",
    (event) => event.preventDefault(),
    options,
  );
  frame = win.requestAnimationFrame(tick);
  return { cancel, current };
}
