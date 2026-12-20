import {
  RemoteLayoutAdapter,
  RemoteScrollInput,
  RemoteScrollMapping,
  type RemoteLayoutState,
} from "@pretable-internal/renderer-dom";
import type {
  PretableRemoteModel,
  PretableRemoteModelSnapshot,
  PretableRemoteViewBudget,
} from "@pretable/core";
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { measureRenderedRowHeight } from "../row-height";

const DOM_CEILING = 8_000_000;
const denied = Symbol("viewport capacity");
interface Options<TRow extends object, TColumns> {
  model: PretableRemoteModel<TRow, TColumns>;
  snapshot: PretableRemoteModelSnapshot<TRow>;
  viewportRef: RefObject<HTMLElement | null>;
  estimate: number;
  viewportHeight?: number;
  overscan?: number;
  measurementKey?: string;
  keyboard?: boolean;
}

interface Frame<TRow extends object> {
  owner: object;
  identityRevision: number;
  snapshot: PretableRemoteModelSnapshot<TRow>;
  budget: PretableRemoteViewBudget;
  state?: RemoteLayoutState<TRow>;
  capacity: boolean;
  domHeight: number;
  rowTop(logicalTop: number): number;
}

const identity = (value: number) => value;

/** One committed viewport owns input, speculative buffers and its projection.
 * The model itself is subscribed by the surface and can outlive this binding. */
function bindViewport<TRow extends object, TColumns>(
  model: PretableRemoteModel<TRow, TColumns>,
  viewport: HTMLElement,
  render: (frame: Frame<TRow>) => void,
) {
  const budget = model.createViewBudget();
  let layout: RemoteLayoutAdapter<TRow> | undefined;
  let input: RemoteScrollInput | undefined;
  let options: Options<TRow, TColumns>;
  let height = 0,
    width = 0,
    overscan = 0;
  let current: (() => void)[] = [];
  let staged: (() => void)[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  let demandKey = "";
  let pendingFocus: number | undefined;
  let requestedTop = 0;
  let identityRevision = budget.identityRevision;
  let frame: Frame<TRow> | undefined;

  function reserveViewport(bytes: number, scrollTop: number) {
    requestedTop = scrollTop;
    const release = budget.viewportBudget.reserve(bytes);
    if (!release) {
      for (const rollback of staged) rollback();
      staged = [];
      return false;
    }
    staged.push(release);
    return true;
  }
  function clear() {
    clearTimeout(timer);
    timer = undefined;
    layout?.dispose();
    layout = undefined;
    input = undefined;
    for (const release of [...current, ...staged]) release();
    current = [];
    staged = [];
  }
  function empty(capacity: boolean) {
    clear();
    demandKey = "";
    frame = {
      owner: model,
      identityRevision,
      snapshot: options.snapshot,
      budget,
      capacity,
      domHeight: 0,
      rowTop: identity,
    };
    render(frame);
  }
  function paint() {
    const state = layout!.getState();
    if (state.snapshot !== options.snapshot) return;
    if (
      !input ||
      input.mapping.totalHeight !== state.totalHeight ||
      input.mapping.viewportHeight !== height
    ) {
      input = new RemoteScrollInput(
        new RemoteScrollMapping(state.totalHeight, height, DOM_CEILING),
        () => options.estimate,
      );
    }
    input.mapping.seek(state.scrollTop);
    // Capture this publication's transform; an event may move input before React paints.
    const projection = new RemoteScrollMapping(
      state.totalHeight,
      height,
      DOM_CEILING,
    );
    projection.seek(state.scrollTop);
    frame = {
      state,
      owner: model,
      identityRevision,
      snapshot: options.snapshot,
      budget,
      capacity: false,
      domHeight: projection.domHeight,
      rowTop: (top) => projection.toDOMRowTop(top),
    };
    render(frame);
  }

  // Only a successful mutation can transfer the candidate viewport charges.
  // A refused plan may follow a measurement commit, so retire the whole layout.
  function mutate(operation: () => boolean | void) {
    try {
      if (operation() === false) throw denied;
      if (staged.length) {
        for (const release of current) release();
        current = staged;
        staged = [];
      }
      return true;
    } catch (error) {
      if (error !== denied && !(error instanceof RangeError)) throw error;
      empty(true);
      return false;
    }
  }

  function prepare() {
    const { snapshot, estimate } = options;
    if (!snapshot.displayCount || height <= 0) return empty(false);
    if (
      height >= DOM_CEILING ||
      snapshot.displayCount * estimate > Number.MAX_SAFE_INTEGER
    )
      return empty(true);
    if (!layout) {
      layout = new RemoteLayoutAdapter<TRow>({
        ...budget,
        estimate,
        reserveViewport,
      });
      layout.setViewport({
        scrollTop: requestedTop,
        viewportHeight: height,
        overscan,
      });
    }
    const candidate = layout.prepare(snapshot);
    const advance = () => {
      timer = undefined;
      if (disposed || model.getSnapshot() !== snapshot) {
        candidate.cancel();
        return;
      }
      const start = performance.now();
      try {
        for (let slice = 0; slice < 8; slice++) {
          if (candidate.advance(128)) {
            if (mutate(() => candidate.commit())) paint();
            return;
          }
          if (performance.now() - start >= 2) break;
        }
        timer = setTimeout(advance, 0);
      } catch (error) {
        candidate.cancel();
        if (!(error instanceof RangeError)) throw error;
        empty(true);
      }
    };
    advance();
  }

  function update(next: Options<TRow, TColumns>) {
    if (disposed || model.getSnapshot() !== next.snapshot) return;
    const previous = options;
    options = next;
    const measuredHeight =
      viewport.clientHeight ||
      (viewport.style.height.endsWith("px")
        ? parseFloat(viewport.style.height)
        : next.viewportHeight) ||
      0;
    const resized =
      height !== measuredHeight || previous?.overscan !== next.overscan;
    const invalidate =
      width !== viewport.clientWidth ||
      previous?.measurementKey !== next.measurementKey;
    // Revocation may be batched with subsequent updates. The view budget's
    // revision survives that batching, even for a single denied sibling range.
    const revoked = identityRevision !== budget.identityRevision;
    identityRevision = budget.identityRevision;
    const replaced = previous?.snapshot !== next.snapshot || revoked;
    if (
      previous?.snapshot.acceptedGeneration !== next.snapshot.acceptedGeneration
    )
      requestedTop = 0;
    if (
      !resized &&
      !invalidate &&
      !replaced &&
      previous?.estimate === next.estimate
    )
      return;
    height = measuredHeight;
    width = viewport.clientWidth;
    if (resized || !previous) overscan = next.overscan ?? 6;
    clearTimeout(timer);
    timer = undefined;
    if (
      revoked ||
      previous?.estimate !== next.estimate ||
      !next.snapshot.displayCount ||
      !height
    )
      clear();
    if (layout && invalidate && !mutate(() => layout!.invalidateMeasurements()))
      return;
    if (
      layout &&
      resized &&
      !mutate(() =>
        layout!.setViewport({
          scrollTop: layout!.getState().scrollTop,
          viewportHeight: height,
          overscan,
        }),
      )
    )
      return;
    if (layout && layout.getState().snapshot === next.snapshot) paint();
    else prepare();
  }

  function measure(state: RemoteLayoutState<TRow>) {
    if (
      disposed ||
      !layout ||
      state !== layout.getState() ||
      state.snapshot !== model.getSnapshot() ||
      !budget.measurementCap
    )
      return;
    const changes: { id: string; height: number }[] = [];
    let measured = 0;
    for (const element of viewport.querySelectorAll<HTMLElement>(
      "[data-pretable-remote-index]",
    )) {
      const row =
        state.rows[
          Number(element.dataset.pretableRemoteIndex) - state.range.start
        ];
      const id = row?.value.businessKey;
      if (!id) continue;
      const actual = measureRenderedRowHeight(element, options.estimate);
      if (actual === options.estimate && row.height === options.estimate)
        continue;
      if (actual !== row.height) changes.push({ id, height: actual });
      if (++measured >= budget.measurementCap) break;
    }
    // A competing view can hold the global measurement allowance. Its refusal
    // leaves the current estimates usable and must not suppress viewport demand.
    if (changes.length)
      mutate(() => {
        if (layout!.measureBatch(changes)) paint();
      });
  }
  function committed(next: Frame<TRow>) {
    if (
      disposed ||
      frame !== next ||
      !input ||
      !next.state ||
      next.snapshot !== model.getSnapshot()
    )
      return;
    const { mapping } = input;
    viewport.scrollTop = mapping.domScrollTop;
    const observed = viewport.scrollTop;
    input.recordDOM(observed);
    if (next.rowTop(next.state.scrollTop) !== observed) {
      const projection = new RemoteScrollMapping(
        mapping.totalHeight,
        height,
        DOM_CEILING,
      );
      projection.seek(next.state.scrollTop);
      frame = {
        ...next,
        rowTop: (top) => projection.toDOMRowTop(top, observed),
      };
      render(frame);
      return;
    }
    const state = next.state;
    measure(state);
    if (frame !== next) return;
    const { snapshot } = next;
    // Coalesce a StrictMode rehearsal, measurement changes and same-turn seeks.
    queueMicrotask(() => {
      if (
        disposed ||
        frame !== next ||
        model.getSnapshot() !== snapshot ||
        snapshot.status.state !== "ready"
      )
        return;
      const { start, end } = state.range;
      const key = [
        snapshot.generation,
        snapshot.projectionRevision,
        snapshot.displayCount,
        start,
        end,
      ].join("/");
      const focusIndex =
        pendingFocus !== undefined &&
        pendingFocus >= start &&
        pendingFocus < end &&
        snapshot.readSlot(pendingFocus)?.kind !== "loaded"
          ? pendingFocus
          : undefined;
      pendingFocus = undefined;
      if (key === demandKey && focusIndex === undefined) return;
      demandKey = key;
      void model.demandViewport({
        start,
        end,
        ...(focusIndex === undefined ? {} : { focusIndex }),
      });
    });
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measure(state));
    for (const row of viewport.querySelectorAll("[data-pretable-remote-index]"))
      observer.observe(row);
    return () => observer.disconnect();
  }

  function move(event: Event, handled: boolean) {
    if (
      !handled ||
      !input ||
      !layout ||
      input.mapping.logicalScrollTop === layout.getState().scrollTop
    )
      return;
    if (event.cancelable) event.preventDefault();
    const scrollTop = input.mapping.logicalScrollTop;
    if (
      mutate(() =>
        layout!.setViewport({ scrollTop, viewportHeight: height, overscan }),
      )
    )
      paint();
  }
  function scroll(event: Event) {
    // A DOM echo during preparation belongs to the previous physical mapping.
    if (input && layout?.getState().snapshot === model.getSnapshot())
      move(event, input.fromDOM(viewport.scrollTop));
  }
  function wheel(event: WheelEvent) {
    if (input && !event.defaultPrevented && event.deltaY)
      move(event, input.wheel(event));
  }
  function key(event: KeyboardEvent) {
    if (
      input &&
      options.keyboard !== false &&
      event.target === viewport &&
      !event.defaultPrevented &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey
    )
      move(event, input.key(event.key));
  }
  function touchStart(event: TouchEvent) {
    if (event.touches.length === 1)
      input?.touchStart(event.touches[0]!.clientY);
    else input?.touchEnd();
  }
  function touchMove(event: TouchEvent) {
    if (input && event.touches.length === 1)
      move(event, input.touchMove(event.touches[0]!.clientY));
    else input?.touchEnd();
  }
  function touchEnd() {
    input?.touchEnd();
  }
  viewport.addEventListener("scroll", scroll);
  viewport.addEventListener("wheel", wheel, { passive: false });
  viewport.addEventListener("keydown", key);
  viewport.addEventListener("touchstart", touchStart);
  viewport.addEventListener("touchmove", touchMove, { passive: false });
  viewport.addEventListener("touchend", touchEnd);
  viewport.addEventListener("touchcancel", touchEnd);
  const observer =
    typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => {
          if (options) update(options);
        })
      : undefined;
  observer?.observe(viewport);
  return {
    update,
    committed,
    reveal(index: number) {
      pendingFocus = index;
      if (!disposed && layout && mutate(() => layout!.reveal(index))) paint();
    },
    dispose() {
      disposed = true;
      observer?.disconnect();
      viewport.removeEventListener("scroll", scroll);
      viewport.removeEventListener("wheel", wheel);
      viewport.removeEventListener("keydown", key);
      viewport.removeEventListener("touchstart", touchStart);
      viewport.removeEventListener("touchmove", touchMove);
      viewport.removeEventListener("touchend", touchEnd);
      viewport.removeEventListener("touchcancel", touchEnd);
      clear();
      budget.dispose();
    },
  };
}

export function useRemoteReadAdapter<TRow extends object, TColumns>(
  options: Options<TRow, TColumns>,
) {
  const { model, snapshot, viewportRef } = options;
  const binding = useRef<
    ReturnType<typeof bindViewport<TRow, TColumns>> | undefined
  >(undefined);
  const [frame, setFrame] = useState<Frame<TRow>>();
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const active = bindViewport(model, viewport, setFrame);
    binding.current = active;
    return () => {
      binding.current = undefined;
      active.dispose();
    };
  }, [model, viewportRef]);
  useLayoutEffect(() => {
    binding.current?.update(options);
  });
  useLayoutEffect(() => {
    if (frame) return binding.current?.committed(frame);
  }, [frame]);
  const reveal = useCallback(
    (index: number) => binding.current?.reveal(index),
    [],
  );
  const sameOwner =
    frame?.owner === model &&
    frame.identityRevision === frame.budget.identityRevision;
  // A demand or notification can publish metadata only. Preserve DOM focus
  // across these reads, but never retain an evicted or replaced record.
  const active =
    sameOwner &&
    (frame.snapshot === snapshot ||
      (frame.snapshot.generation === snapshot.generation &&
        frame.snapshot.acceptedGeneration === snapshot.acceptedGeneration &&
        frame.snapshot.projectionRevision === snapshot.projectionRevision &&
        frame.snapshot.displayCount === snapshot.displayCount &&
        frame.snapshot.status.state === snapshot.status.state &&
        frame.state?.rows.every(({ index, value: { slot } }) => {
          const next = snapshot.readSlot(index);
          return slot.kind === "loaded"
            ? next?.kind === "loaded" && slot.node === next.node
            : next?.kind === slot.kind;
        })))
      ? frame
      : undefined;
  // Keep the physical extent while a cooperative publication replaces its
  // predecessor. Never expose that publication's rows against a newer read.
  const spacer =
    sameOwner &&
    frame.snapshot.acceptedGeneration === snapshot.acceptedGeneration
      ? frame.domHeight
      : 0;
  return {
    state: active?.state,
    budget: frame?.owner === model ? frame.budget : undefined,
    capacity: active?.capacity ?? false,
    domHeight: spacer,
    rowTop: active?.rowTop ?? identity,
    reveal,
  };
}
