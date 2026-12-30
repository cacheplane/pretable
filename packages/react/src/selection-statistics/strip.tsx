import {
  createElement,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { PretableSurfaceMessages } from "../pretable-surface";
import type { PretableLocale } from "../locale";
import {
  type StatisticsRequest,
  useSelectionStatistics,
} from "./use-selection-statistics";

type Messages = Required<PretableSurfaceMessages>;
type Reading = Pick<
  ReturnType<typeof useSelectionStatistics>,
  "result" | "multiple"
>;
interface Text {
  selection: string;
  cells?: string;
  numbers?: string;
  reason?: string;
  metrics?: { part: string; label: string; value: string }[];
  speech: string;
}

function format(
  { result, multiple }: Reading,
  messages: Messages,
  locale: PretableLocale | undefined,
  formats: ReadonlyMap<string, Intl.NumberFormat>,
): Text {
  const label = messages.selectionStatisticsLabel;
  const selection = label({ part: "selection" });
  const state = messages.selectionStatisticsState;
  const unavailable = () => {
    const reason = state({ state: "unavailable" });
    return {
      selection,
      reason,
      speech: multiple
        ? messages.selectionStatisticsAnnouncement({ selection, reason })
        : "",
    };
  };
  try {
    if (result.kind === "unavailable") return unavailable();
    if (result.kind === "idle" || result.kind === "pending")
      return { selection, reason: state({ state: result.kind }), speech: "" };
    const decimal = new Intl.NumberFormat(locale);
    const cells = messages.selectionStatisticsCount({
      unit: "cells",
      count: result.kind === "single" ? 1 : result.cells,
      formatted: decimal.format(result.kind === "single" ? 1 : result.cells),
    });
    if (result.kind === "single") return { selection, cells, speech: "" };
    const numbers = messages.selectionStatisticsCount({
      unit: "numbers",
      count: result.numbers,
      formatted: decimal.format(result.numbers),
    });
    const reason =
      result.kind === "counts" ? state({ state: result.reason }) : undefined;
    const metrics =
      result.kind === "values"
        ? (["sum", "average", "min", "max"] as const).map((part) => ({
            part,
            label: label({ part }),
            value: (formats.get(result.columnId) ?? decimal).format(
              result[part],
            ),
          }))
        : undefined;
    const text = { selection, cells, numbers, reason, metrics };
    return { ...text, speech: messages.selectionStatisticsAnnouncement(text) };
  } catch {
    return unavailable();
  }
}

function useAnnouncement(
  viewportRef: RefObject<HTMLDivElement | null>,
  job: object,
  speech: string,
) {
  const [held, setHeld] = useState(false);
  const [spoken, setSpoken] = useState<{ job: typeof job; speech: string }>();
  if (spoken && (spoken.job !== job || speech !== spoken.speech))
    setSpoken(undefined);
  useLayoutEffect(() => {
    let active: number | null = null;
    const press = (event: PointerEvent) => {
      if (
        active !== null ||
        !(event.target instanceof Node) ||
        !viewportRef.current?.contains(event.target)
      )
        return;
      active = event.pointerId;
      setHeld(true);
    };
    const reset = () => {
      if (active === null) return;
      active = null;
      setHeld(false);
    };
    const release = (event: PointerEvent) => {
      if (event.pointerId === active) reset();
    };
    // The viewport can be replaced while the strip stays mounted, for
    // example when a host first supplies a data lifecycle state.
    window.addEventListener("pointerdown", press, true);
    window.addEventListener("pointerup", release, true);
    window.addEventListener("pointercancel", release, true);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("pointerdown", press, true);
      window.removeEventListener("pointerup", release, true);
      window.removeEventListener("pointercancel", release, true);
      window.removeEventListener("blur", reset);
    };
  }, [viewportRef]);
  useLayoutEffect(() => {
    if (!speech || held || spoken) return;
    const timer = setTimeout(() => setSpoken({ job, speech }), 300);
    return () => clearTimeout(timer);
  }, [held, job, speech, spoken]);
  return spoken?.job === job && spoken.speech === speech ? speech : "";
}

export function SelectionStatisticsStrip<Row extends object>({
  savedLabel,
  request,
  viewportRef,
  messages,
  onHeightChange,
  locale,
  numberFormats,
}: {
  savedLabel?: string;
  request: StatisticsRequest<Row>;
  viewportRef: RefObject<HTMLDivElement | null>;
  messages: Messages;
  onHeightChange: (height: number) => void;
  locale: PretableLocale | undefined;
  numberFormats: ReadonlyMap<string, Intl.NumberFormat>;
}) {
  const root = useRef<HTMLElement>(null);
  const band = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  const { result, job, multiple } = useSelectionStatistics(request);
  const [slow, setSlow] = useState<typeof job>();
  if (slow && slow !== job) setSlow(undefined);
  useLayoutEffect(() => {
    if (result.kind !== "pending") return;
    const timer = setTimeout(() => setSlow(job), 150);
    return () => clearTimeout(timer);
  }, [job, result.kind]);
  const text = useMemo(
    () => format({ result, multiple }, messages, locale, numberFormats),
    [result, multiple, messages, locale, numberFormats],
  );
  // Estimate the label budget independently of the current answer. Reserve
  // the wider layout even while idle so translations never move the grid.
  const longLabels = useMemo(() => {
    const parts = ["selection", "sum", "average", "min", "max"] as const;
    const labels = parts.map((part) =>
      messages.selectionStatisticsLabel({ part }),
    );
    for (const unit of ["cells", "numbers"] as const)
      labels.push(
        messages.selectionStatisticsCount({ unit, count: 2, formatted: "2" }),
      );
    return labels.join("").length > 48;
  }, [messages]);
  const speech = useAnnouncement(viewportRef, job, text.speech);
  const reason =
    result.kind === "pending" && slow !== job ? undefined : text.reason;
  useLayoutEffect(() => {
    const element = root.current;
    const content = band.current;
    if (!element || !content) return;
    const measure = () => {
      onHeightChange(element.offsetHeight || 48);
      setOverflow(content.scrollWidth > content.clientWidth);
    };
    measure();
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(measure);
    observer?.observe(element);
    return () => observer?.disconnect();
  }, [onHeightChange, text, reason]);
  useLayoutEffect(() => () => onHeightChange(0), [onHeightChange]);

  return (
    <section
      ref={root}
      data-pretable-selection-statistics=""
      data-pretable-selection-state={result.kind}
      data-pretable-long-labels={longLabels ? "" : undefined}
      aria-label={messages.selectionStatisticsLabel({ part: "region" })}
    >
      <div
        ref={band}
        data-pretable-selection-band=""
        tabIndex={overflow ? 0 : undefined}
        role={overflow ? "region" : undefined}
        onKeyDown={(event) => {
          if (
            !overflow ||
            event.defaultPrevented ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey ||
            (event.key !== "ArrowLeft" && event.key !== "ArrowRight")
          )
            return;
          // WebKit can skip native arrow scrolling. In RTL, scrollLeft
          // becomes negative toward the left, so the same deltas apply.
          event.preventDefault();
          event.currentTarget.scrollLeft +=
            event.key === "ArrowRight" ? 40 : -40;
        }}
        aria-label={
          overflow
            ? messages.selectionStatisticsLabel({ part: "metrics" })
            : undefined
        }
      >
        <div data-pretable-selection-counts="">
          <strong>
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              aria-hidden="true"
            >
              <path d="M6 2H2v4m8-4h4v4M2 10v4h4m8-4v4h-4" />
              <rect
                x="5"
                y="5"
                width="6"
                height="6"
                stroke="none"
                fill="currentColor"
                opacity=".3"
              />
            </svg>
            {text.selection}
            {savedLabel && (
              <span data-pretable-batch-saved="">{savedLabel}</span>
            )}
          </strong>
          {text.cells && <span>{text.cells}</span>}
          {text.numbers && <span>{text.numbers}</span>}
        </div>
        {reason && <span>{reason}</span>}
        {text.metrics && (
          <dl>
            {text.metrics.map(({ part, label, value }) => (
              <div key={part}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <span
        role="status"
        aria-live="polite"
        aria-atomic="true"
        style={{
          position: "absolute",
          width: 1,
          height: 1,
          overflow: "hidden",
          clipPath: "inset(50%)",
        }}
      >
        {speech}
      </span>
    </section>
  );
}
