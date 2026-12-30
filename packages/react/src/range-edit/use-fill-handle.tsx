import {
  createElement,
  Fragment,
  useId,
  useLayoutEffect,
  useRef,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from "react";
import { available } from "./fill-geometry";
import { trackFill, type FillView } from "./fill-drag";

interface Options extends Omit<FillView, "sourceCell"> {
  enabled: boolean;
  grid: RefObject<HTMLElement | null>;
  busy: () => boolean;
}

function describe(source: HTMLElement, id: string, visible: boolean) {
  const ids = (source.getAttribute("aria-describedby") ?? "")
    .split(/\s+/)
    .filter((value) => value && value !== id);
  if (visible) ids.push(id);
  if (ids.length) source.setAttribute("aria-describedby", ids.join(" "));
  else source.removeAttribute("aria-describedby");
}

export function useFillHandle(options: Options) {
  const description = useId();

  const handle = useRef<HTMLSpanElement>(null);
  const view = {
    ...options,
    sourceCell: () => handle.current?.parentElement ?? null,
  };
  const latest = useRef(view);
  const refreshInput = useRef<() => void>(undefined);
  const feedback = useRef<HTMLSpanElement>(null);
  const active = useRef<ReturnType<typeof trackFill> | undefined>(undefined);
  const consumed = useRef<number[]>([]);
  const touch = useRef(false);
  const { range, enabled } = options;
  useLayoutEffect(() => {
    latest.current = view;
    if (active.current && (!active.current.current() || view.busy()))
      active.current.cancel();
  });
  useLayoutEffect(() => () => active.current?.cancel(), []);
  useLayoutEffect(() => {
    const grid = view.grid.current;
    const square = handle.current;
    const source = square?.parentElement;
    if (!grid || !square || !source) return;
    const fine = window.matchMedia?.("(any-pointer: fine)");
    const refresh = () => {
      const visible =
        !touch.current &&
        fine?.matches !== false &&
        !view.busy() &&
        available(source, grid, view);
      square.hidden = !visible;
      square.toggleAttribute("data-pretable-fill-handle", visible);
      describe(source, description, visible);
    };
    refreshInput.current = refresh;
    refresh();
    source.addEventListener("focus", refresh);
    source.addEventListener("blur", refresh);
    grid.addEventListener("scroll", refresh);
    window.addEventListener("pointerup", refresh);
    window.addEventListener("pointercancel", refresh);
    fine?.addEventListener("change", refresh);
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(refresh);
    observer?.observe(grid);
    observer?.observe(source);
    return () => {
      observer?.disconnect();
      describe(source, description, false);
      refreshInput.current = undefined;
      source.removeEventListener("focus", refresh);
      source.removeEventListener("blur", refresh);
      grid.removeEventListener("scroll", refresh);
      window.removeEventListener("pointerup", refresh);
      window.removeEventListener("pointercancel", refresh);
      fine?.removeEventListener("change", refresh);
    };
  });
  function start(event: PointerEvent<HTMLSpanElement>) {
    const grid = view.grid.current;
    const output = feedback.current;
    const cell = event.currentTarget.parentElement;
    if (
      !grid ||
      !cell ||
      !output ||
      event.button !== 0 ||
      !event.isPrimary ||
      !(event.pointerType === "mouse" || event.pointerType === "pen") ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      view.busy() ||
      !available(cell, grid, view)
    )
      return;
    const press = range.beginFillHandle();
    if (!press) return;
    event.preventDefault();
    event.stopPropagation();
    active.current = trackFill(
      grid,
      output,
      press,
      event.nativeEvent,
      () => latest.current,
      (id) => consumed.current.push(id),
      () => {
        active.current = undefined;
      },
    );
  }
  function input(event: PointerEvent) {
    if (event.type === "pointerdown") consumed.current = [];
    const coarse = event.pointerType === "touch";
    if (touch.current === coarse) return;
    touch.current = coarse;
    refreshInput.current?.();
  }
  function suppress(event: MouseEvent) {
    const id = (event.nativeEvent as globalThis.PointerEvent).pointerId;
    if (!consumed.current.length || (id > 0 && !consumed.current.includes(id)))
      return;
    if (
      event.detail === 0 &&
      !(
        event.target instanceof Element &&
        event.target.closest("[data-pretable-fill-handle]")
      )
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    if (event.type === "dblclick") consumed.current = [];
  }
  return {
    tracking: () => !!active.current,
    events: enabled
      ? {
          onPointerDownCapture: input,
          onPointerMoveCapture: input,
          onClickCapture: suppress,
          onDoubleClickCapture: suppress,
        }
      : undefined,
    handle: range.handleSource && (
      <span
        ref={handle}
        data-pretable-fill-corner=""
        hidden
        aria-hidden="true"
        title={range.fillLabel({ part: "handleHint" })}
        onPointerDown={start}
      />
    ),
    feedback: enabled && (
      <>
        {range.handleSource && (
          <span id={description} hidden>
            {range.fillLabel({ part: "handleDescription" })}
          </span>
        )}
        <span
          hidden
          ref={feedback}
          aria-hidden="true"
          data-pretable-fill-feedback=""
        />
      </>
    ),
  };
}
