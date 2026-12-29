import { createElement, Fragment, useLayoutEffect, useRef } from "react";
import { usePretableComponents } from "../components/context";
import type { RangeDialog, useRangeEdit } from "./use-range-edit";

export function FillDownReview<Row extends object>({
  state,
  dialog,
  id,
}: {
  state: ReturnType<typeof useRangeEdit<Row>>;
  dialog: RangeDialog<Row>;
  id: string;
}) {
  const { Button } = usePretableComponents();
  const { label, fillLabel: fill, cancel, reviewAgain, submit } = state;
  const { rowLabels, column, review, checking, error } = dialog;
  const source = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const preview = review?.fillDown;
  const issue = error ?? preview?.sourceError;
  const show = !issue && preview;
  const close = !!issue || preview?.changed === 0;
  const count = dialog.count - 1;
  const name = column.header ?? column.id;
  const value = (raw: unknown) => {
    if (raw == null || raw === "") return fill({ part: "empty" });
    if (typeof raw === "boolean")
      return label({ part: raw ? "true" : "false" });
    if (Object.is(raw, -0)) return "-0";
    if (column.type === "enum") {
      const options = column.options ?? [];
      const option = options.find((o) => o.value === raw);
      if (option?.label) {
        const ambiguous = options.some(
          (o) => o !== option && (o.label ?? o.value) === option.label,
        );
        return ambiguous
          ? option.label + " (" + option.value + ")"
          : option.label;
      }
    }
    return String(raw);
  };
  // Keep a single verbatim copy of long proposals in the source region.
  // Repeating them can turn one destination into many screens of text.
  const sourceValue = show ? value(show.source.value) : "";
  const longSource = sourceValue.length > 48 || /[\r\n]/u.test(sourceValue);
  const proposed = longSource ? fill({ part: "sourceValue" }) : sourceValue;
  const feedback = issue
    ? (dialog.lockMessage ?? fill({ part: issue }))
    : checking || !preview
      ? fill({ part: "checking", count })
      : close
        ? fill({ part: "unchanged", count })
        : "";
  useLayoutEffect(() => {
    if (!show) return;
    const regions = [source.current!, list.current!];
    const measure = () => {
      for (const region of regions)
        region.tabIndex = region.scrollHeight > region.clientHeight ? 0 : -1;
    };
    measure();
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(measure);
    for (const region of regions) observer?.observe(region);
    return () => observer?.disconnect();
  }, [show, fill]);
  return (
    <div>
      <div
        role="heading"
        aria-level={2}
        tabIndex={-1}
        id={id + "-title"}
        data-pretable-fill-heading=""
      >
        {fill({ part: "action" })}
      </div>
      <span id={id + "-targets"}>
        {show && show.changed
          ? fill({
              part: "summary",
              column: name,
              count: show.changed,
              matched: show.matched,
            })
          : name}
      </span>
      {show && (
        <>
          <div
            ref={source}
            id={id + "-source"}
            role="region"
            aria-labelledby={id + "-origin"}
            data-pretable-fill-source={longSource ? "long" : ""}
          >
            <span id={id + "-origin"}>
              {fill({ part: "source" })} · {rowLabels?.[0]}
            </span>
            <span data-pretable-fill-value="" dir="auto">
              {sourceValue}
            </span>
          </div>
          <span id={id + "-count"} className="pt-sr-only">
            {fill({ part: "destinations", count })}
          </span>
          <div
            ref={list}
            role="list"
            aria-labelledby={id + "-count"}
            data-pretable-fill-list=""
          >
            {show.destinations.map((cell, index) => (
              <div role="listitem" key={index}>
                <span>{rowLabels?.[index + 1]}</span>
                {cell.matches ? (
                  <span>{fill({ part: "matches" })}</span>
                ) : (
                  <div>
                    <bdi>{value(cell.value)}</bdi>
                    <span className="pt-sr-only">{fill({ part: "to" })}</span>
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 16 16"
                      data-pretable-icon=""
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    >
                      <path d="M2 8h12m-5-5 5 5-5 5" />
                    </svg>
                    <span data-pretable-fill-value="" dir="auto">
                      {proposed}
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      <div
        id={id + "-feedback"}
        role="status"
        aria-atomic="true"
        data-pretable-range-error={issue ? "" : undefined}
      >
        {feedback}
      </div>
      <footer>
        <Button
          site="range-cancel"
          onClick={cancel}
          aria-describedby={feedback ? id + "-feedback" : undefined}
        >
          {label({ part: close ? "close" : "cancel" })}
        </Button>
        {issue === "conflict" ? (
          <Button site="range-apply" onClick={reviewAgain}>
            {fill({ part: "reviewAgain" })}
          </Button>
        ) : (
          show &&
          show.changed > 0 && (
            <Button
              site="range-apply"
              disabled={checking}
              onClick={() => void submit()}
            >
              {fill({ part: "confirm", count: show.changed })}
            </Button>
          )
        )}
      </footer>
    </div>
  );
}
