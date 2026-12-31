import {
  RemoteScrollInput,
  RemoteScrollMapping,
  type RemoteLayoutState,
} from "@pretable-internal/renderer-dom";
import type {
  PretableRemoteModel,
  PretableRemoteModelSnapshot,
  PretableRemoteViewBudget,
  PretableRemoteView,
} from "@pretable/core";
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import {
  advanceLayout,
  prepareSuccessor,
  RemoteGeometry,
} from "./remote-geometry";
import { observeLateLayout } from "../late-layout";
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
  scopes?: readonly ("filtered" | "all")[];
}

interface Frame<TRow extends object> {
  owner: object;
  identityRevision: number;
  snapshot: PretableRemoteModelSnapshot<TRow>;
  budget: PretableRemoteViewBudget;
  state?: RemoteLayoutState<TRow>;
  capacity: boolean;
  ownerCapacity: boolean;
  prepared?: boolean;
  domHeight: number;
  rowTop(logicalTop: number): number;
}

const identity = (value: number) => value;

/** One committed viewport owns input, speculative buffers and its projection.
 * The model itself is subscribed by the surface and can outlive this binding. */
function bindViewport<TRow extends object, TColumns>(
  model: PretableRemoteModel<TRow, TColumns>,
  viewport: HTMLElement,
  render: (frame: Frame<TRow>, silent?: boolean) => void,
) {
  const budget = model.createViewBudget();
  let geometry: RemoteGeometry<TRow> | undefined;
  let layout: RemoteGeometry<TRow>["layout"] | undefined;
  let retiring:
    { generation: number; geometry?: RemoteGeometry<TRow> } | undefined;
  let view: PretableRemoteView | undefined;
  let refused = false;
  let input: RemoteScrollInput | undefined;
  let options: Options<TRow, TColumns>;
  let height = 0,
    width = 0,
    overscan = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  let demandKey = "";
  let pendingFocus: number | undefined;
  let requestedTop = 0;
  let identityRevision = budget.identityRevision;
  let frame: Frame<TRow> | undefined;

  function clear() {
    clearTimeout(timer);
    timer = undefined;
    geometry?.dispose();
    geometry = layout = input = undefined;
  }
  function retire() {
    if (!retiring) return;
    for (const action of versionActions())
      action.removeAttribute("aria-disabled");
    retiring.geometry?.dispose();
    retiring = undefined;
  }

  function versionActions() {
    return (
      viewport
        .closest("[data-pretable-remote]")
        ?.querySelectorAll<HTMLElement>(
          "[data-pretable-remote-version-action]",
        ) ?? []
    );
  }

  // Only opted-in grids participate in the shared handover. Manual windows
  // and the existing single-owner model keep their original demand path.
  function attachView() {
    if (!model.liveValues?.getSnapshot().available || !model.registerView)
      return;
    try {
      view = model.registerView({
        deferRevocationRelease: true,
        prepare(snapshot, signal) {
          const before = geometry;
          const { estimate, measurementKey } = options;
          const dimensions = {
            viewportHeight: height,
            overscan,
            scrollTop: requestedTop,
          };
          const ready = () =>
            !disposed &&
            !signal.aborted &&
            geometry === before &&
            identityRevision === budget.identityRevision &&
            estimate === options.estimate &&
            measurementKey === options.measurementKey &&
            dimensions.viewportHeight === height &&
            dimensions.overscan === overscan;
          function install(next?: RemoteGeometry<TRow>) {
            clearTimeout(timer);
            timer = undefined;
            retiring = { generation: snapshot.generation, geometry };
            for (const action of versionActions())
              action.setAttribute("aria-disabled", "true");
            geometry = next;
            layout = next?.layout;
            options = { ...options, snapshot };
            // The model notifies all roots only after every frame is installed.
            if (!next) return empty(false, true);
            requestedTop = next.requestedTop;
            paint(true);
          }
          // A hidden grid can still display summaries. Acknowledge that frame
          // without constructing a scroll mapping for a zero-height viewport.
          if (!snapshot.displayCount || height <= 0)
            return Promise.resolve({
              ready,
              commit: () => install(),
              cancel() {},
            });
          if (
            height >= DOM_CEILING ||
            snapshot.displayCount * estimate > Number.MAX_SAFE_INTEGER
          )
            throw new RangeError("Remote layout capacity");
          const next = new RemoteGeometry<TRow>(
            model.createViewBudget(),
            estimate,
          );
          next.layout.setViewport(dimensions);
          return prepareSuccessor(snapshot, signal, next, layout, ready, () =>
            install(next),
          );
        },
        revoke() {
          if (!retiring) return;
          // The model can revoke A before this React root has presented B.
          // React still owns A's event handlers until its next DOM commit.
          // Conceal immediately, keeping both geometry and payload charged.
          conceal();
        },
      });
      refused = false;
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      refused = true;
    }
  }
  attachView();
  let restore: (() => void) | undefined;
  function conceal() {
    if (restore) return;
    const root = viewport.closest("[data-pretable-remote]");
    const protectedElements = root
      ? [
          ...root.querySelectorAll<HTMLElement>(
            "[data-pretable-remote-content]",
          ),
        ]
      : [viewport];
    const { status } = model.getSnapshot();
    // A range denial retires protected rows and summaries but the viewport
    // remains the safe destination for a removed cell in this same result.
    const grid = viewport.closest<HTMLElement>('[role="treegrid"]');
    if (
      status.state === "ready" &&
      identityRevision !== budget.identityRevision &&
      grid
    ) {
      const index = protectedElements.indexOf(grid);
      const rows = viewport.querySelector<HTMLElement>('[role="rowgroup"]');
      if (index >= 0 && rows) protectedElements[index] = rows;
      const active = viewport.ownerDocument.activeElement;
      if (active !== viewport && viewport.contains(active))
        viewport.focus({ preventScroll: true });
    } else if (
      status.state === "error" &&
      status.error.code === "unauthorized" &&
      root?.contains(viewport.ownerDocument.activeElement)
    ) {
      root
        .querySelector<HTMLElement>(
          '[data-pretable-remote-updates] [role="status"]',
        )
        ?.focus({ preventScroll: true });
    }
    const display = protectedElements.map((element) => element.style.display);
    for (const element of protectedElements) element.style.display = "none";
    restore = () => {
      protectedElements.forEach((element, index) => {
        element.style.display = display[index]!;
      });
      restore = undefined;
    };
  }

  function empty(capacity: boolean, silent = false) {
    clear();
    demandKey = "";
    frame = {
      owner: model,
      identityRevision,
      snapshot: options.snapshot,
      budget,
      capacity,
      ownerCapacity: !!view?.capacity,
      domHeight: 0,
      rowTop: identity,
    };
    render(frame, silent);
  }
  function paint(silent = false) {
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
      prepared: silent,
      owner: model,
      identityRevision,
      snapshot: options.snapshot,
      budget,
      capacity: false,
      ownerCapacity: !!view?.capacity,
      domHeight: projection.domHeight,
      rowTop: (top) => projection.toDOMRowTop(top),
    };
    render(frame, silent);
  }

  // Only a successful mutation can transfer the candidate viewport charges.
  // A refused plan may follow a measurement commit, so retire the whole layout.
  function mutate(operation: () => boolean | void) {
    try {
      if (operation() === false) throw denied;
      geometry!.accept();
      requestedTop = geometry!.requestedTop;
      return true;
    } catch (error) {
      if (error !== denied && !(error instanceof RangeError)) throw error;
      requestedTop = geometry?.requestedTop ?? requestedTop;
      empty(true);
      return false;
    }
  }

  function prepare() {
    const { snapshot, estimate } = options;
    if (refused) return empty(true);
    if (!snapshot.displayCount || height <= 0) return empty(false);
    if (
      height >= DOM_CEILING ||
      snapshot.displayCount * estimate > Number.MAX_SAFE_INTEGER
    )
      return empty(true);
    if (!layout) {
      geometry = new RemoteGeometry<TRow>(model.createViewBudget(), estimate);
      layout = geometry.layout;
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
      try {
        if (advanceLayout(candidate)) {
          if (mutate(() => candidate.commit())) paint();
          return;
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
    if (!previous || previous.scopes?.join() !== next.scopes?.join())
      view?.setSummaryScopes(next.scopes ?? []);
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
    if (disposed || next.budget !== budget) return;
    if (
      next.snapshot.generation === model.getSnapshot().generation &&
      next.identityRevision === budget.identityRevision
    ) {
      restore?.();
      if (retiring && next.snapshot.generation >= retiring.generation) {
        // Refresh can supersede B before React presents it. Either committed
        // replacement removes A's DOM handlers and satisfies B's barrier.
        const generation = retiring.generation;
        retire();
        view?.presented(generation);
      }
    }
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
      void (view ?? model).demandViewport({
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
      retiring ||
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
  const stopLateLayout = observeLateLayout(
    viewport,
    () => {
      if (layout) measure(layout.getState());
    },
    () => {
      if (disposed || !layout) return;
      clearTimeout(timer);
      timer = undefined;
      if (!mutate(() => layout!.invalidateMeasurements())) return;
      if (layout.getState().snapshot === options.snapshot) paint();
      else prepare();
    },
  );
  let capacity = view?.capacity;
  const unsubscribe =
    view || refused
      ? model.subscribe(() => {
          if (view?.capacity !== capacity) {
            capacity = view?.capacity;
            if (frame) {
              frame = { ...frame, ownerCapacity: !!capacity };
              render(frame);
            }
          }
          if (!options || identityRevision === budget.identityRevision) return;
          conceal();
        })
      : undefined;
  return {
    update,
    committed,
    retry() {
      if (!refused) return (view ?? model).retry();
      // The failed registration never owned a viewport. Retry it locally
      // before handing the mounted grid its current summary and row demand.
      attachView();
      if (view) {
        view.setSummaryScopes(options.scopes ?? []);
        prepare();
      }
    },
    reveal(index: number) {
      pendingFocus = index;
      if (!disposed && layout && mutate(() => layout!.reveal(index))) paint();
    },
    dispose() {
      disposed = true;
      observer?.disconnect();
      stopLateLayout();
      viewport.removeEventListener("scroll", scroll);
      viewport.removeEventListener("wheel", wheel);
      viewport.removeEventListener("keydown", key);
      viewport.removeEventListener("touchstart", touchStart);
      viewport.removeEventListener("touchmove", touchMove);
      viewport.removeEventListener("touchend", touchEnd);
      viewport.removeEventListener("touchcancel", touchEnd);
      unsubscribe?.();
      restore?.();
      clear();
      retire();
      view?.dispose();
      budget.dispose();
    },
  };
}

// A model notification may render before a queued React state update.
// Read the installed geometry synchronously on the very same render.
function frameStore<Row extends object>() {
  let frame: Frame<Row> | undefined;
  let notify: (() => void) | undefined;
  return {
    read: () => frame,
    subscribe(listener: () => void) {
      notify = listener;
      return () => {
        notify = undefined;
      };
    },
    publish(next: Frame<Row>, silent = false) {
      frame = next;
      if (!silent) notify?.();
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
  const [store] = useState(frameStore<TRow>);
  const frame = useSyncExternalStore(store.subscribe, store.read, store.read);
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const active = bindViewport(model, viewport, store.publish);
    binding.current = active;
    return () => {
      binding.current = undefined;
      active.dispose();
    };
  }, [model, viewportRef, store]);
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
  const retry = useCallback(() => binding.current?.retry(), []);
  const sameOwner =
    frame?.owner === model &&
    frame.identityRevision === frame.budget.identityRevision;
  // A later publication may already have filled B's missing cells before
  // React presents its prepared frame. Keep this render wholly on the prepared
  // snapshot until update() installs the newer layout. Revocation always wins.
  const displayed =
    sameOwner &&
    frame.prepared &&
    snapshot.status.state === "ready" &&
    frame.snapshot.generation === snapshot.generation &&
    frame.snapshot.continuityId === snapshot.continuityId &&
    frame.snapshot.projectionRevision === snapshot.projectionRevision &&
    frame.snapshot.displayCount === snapshot.displayCount &&
    frame.state?.rows.every(({ index, value: { slot } }) => {
      if (slot.kind !== "loaded") return true;
      const replacement = snapshot.readSlot(index);
      return replacement?.kind === "loaded" && replacement.node === slot.node;
    })
      ? frame.snapshot
      : snapshot;
  // A demand or notification can publish metadata only. Preserve DOM focus
  // across these reads, but never retain an evicted or replaced record.
  const active =
    sameOwner &&
    (frame.snapshot === displayed ||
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
    snapshot: displayed,
    state: active?.state,
    budget: frame?.owner === model ? frame.budget : undefined,
    capacity: !!active?.capacity || !!active?.ownerCapacity,
    retry,
    domHeight: spacer,
    rowTop: active?.rowTop ?? identity,
    reveal,
  };
}
