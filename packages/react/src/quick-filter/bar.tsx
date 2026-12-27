import {
  createElement,
  Fragment,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { FunnelIcon, CloseIcon } from "../icons";
import type { PretableSurfaceMessages } from "../pretable-surface";
import type { useQuickFilter } from "./use-quick-filter";

type Messages = Required<PretableSurfaceMessages>;
type Field = NonNullable<ReturnType<typeof useQuickFilter>["field"]>;

export function QuickFilterBar({
  filter,
  table,
  messages,
  decimal,
  trigger,
  disabled,
  showColumns,
  onExit,
}: {
  filter: Field;
  table: string;
  messages: Messages;
  decimal: Intl.NumberFormat;
  trigger: ReactNode;
  disabled: boolean;
  showColumns?: () => void;
  onExit: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const exiting = useRef(false);
  const clear = useRef<HTMLButtonElement>(null);
  const id = useId();
  const label = (part: Parameters<Messages["quickFilterLabel"]>[0]["part"]) =>
    messages.quickFilterLabel({ part, table });
  const state = (part: Parameters<Messages["quickFilterState"]>[0]["state"]) =>
    messages.quickFilterState({ state: part });
  const {
    busy,
    count,
    total,
    applied,
    value,
    noColumns,
    failed,
    limited,
    rejected,
  } = filter;
  const [delayed, setDelayed] = useState<string>();
  if (delayed !== undefined && (!busy || delayed !== value))
    setDelayed(undefined);
  useLayoutEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setDelayed(value), 300);
    return () => clearTimeout(timer);
  }, [busy, value]);
  const countText =
    count === undefined
      ? ""
      : messages.quickFilterCount({
          count,
          total,
          formattedCount: decimal.format(count),
          formattedTotal: decimal.format(total),
        });
  const problem = limited
    ? state("limit")
    : noColumns
      ? state("no-columns")
      : failed
        ? state("error")
        : rejected
          ? state("rejected")
          : "";
  const status =
    problem ||
    (busy ? state(applied === undefined ? "pending" : "previous") : countText);
  const previous = applied !== undefined && (busy || failed || limited);
  const speech = busy ? (delayed === value ? status : "") : status;
  return (
    <div data-pretable-quick-filter="">
      <label htmlFor={id}>
        <span>{label("label")}</span>
      </label>
      <div
        data-pretable-find-field=""
        data-pretable-quick-filter-field=""
        data-pretable-quick-filter-active={value ? "" : undefined}
      >
        <FunnelIcon />
        <input
          ref={input}
          type="text"
          id={id}
          value={value}
          disabled={disabled || (noColumns && !value)}
          aria-label={label("field")}
          aria-describedby={
            id + "-description" + (previous ? " " + id + "-previous" : "")
          }
          aria-invalid={limited || failed || undefined}
          placeholder={label("placeholder")}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          onChange={(e) => filter.change(e.currentTarget.value)}
          onCompositionStart={(e) => filter.change(e.currentTarget.value, true)}
          onCompositionEnd={(e) => filter.change(e.currentTarget.value, false)}
          onBlur={(e) => {
            if (!exiting.current && e.relatedTarget !== clear.current)
              filter.flush();
          }}
          onKeyDown={(e) => {
            if (
              filter.composing ||
              e.nativeEvent.isComposing ||
              e.keyCode === 229
            )
              return;
            if (e.key === "Enter") {
              e.preventDefault();
              filter.flush();
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              filter.cancel();
              exiting.current = true;
              onExit();
              exiting.current = false;
            }
          }}
        />
        {(value || failed) && (
          <button
            type="button"
            ref={clear}
            disabled={disabled}
            aria-label={label("clear")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              input.current?.focus({ preventScroll: true });
              filter.clear();
            }}
          >
            <CloseIcon />
          </button>
        )}
      </div>
      <div data-pretable-quick-filter-actions="">
        <span id={id + "-description"}>
          <span data-pretable-quick-filter-count="">
            {problem && countText ? countText : status}
          </span>
          {problem && countText && <span>{problem}</span>}
        </span>
        {failed && !limited && !noColumns && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              input.current?.focus({ preventScroll: true });
              filter.retry();
            }}
          >
            {label("retry")}
          </button>
        )}
        {noColumns && showColumns && (
          <button type="button" onClick={showColumns}>
            {label("columns")}
          </button>
        )}
        {trigger && (
          <>
            <span data-pretable-quick-filter-divider="" aria-hidden="true" />
            {trigger}
          </>
        )}
      </div>
      {previous && (
        <span
          id={id + "-previous"}
          data-pretable-quick-filter-previous=""
          className={busy && delayed !== value ? "pt-sr-only" : undefined}
        >
          {applied ? (
            <>
              {state("applied")} <bdi>{applied}</bdi>
            </>
          ) : (
            state("unfiltered")
          )}
        </span>
      )}
      <span
        className="pt-sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {speech}
      </span>
    </div>
  );
}
