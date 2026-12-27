import {
  createElement,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChevronDownIcon, CloseIcon } from "../icons";
import type { PretableSurfaceMessages } from "../pretable-surface";
import type { FindSpan } from "./match";
import type { useFind } from "./use-find";

type Messages = Required<PretableSurfaceMessages>;
type Finder = Omit<ReturnType<typeof useFind>, "decorate">;

function Lens() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="8.5" cy="8.5" r="6" />
      <path d="m13 13 5 5" />
    </svg>
  );
}

export function FindBar({
  finder,
  table,
  messages,
  decimal,
  labelForColumn,
  disabled,
  disabledReason,
  showFind = true,
  quickFilter,
  onHeightChange,
  onOpen,
  onClose,
}: {
  finder: Finder;
  table: string;
  messages: Messages;
  decimal: Intl.NumberFormat;
  labelForColumn: (id: string) => string;
  disabled: boolean;
  disabledReason?: string;
  showFind?: boolean;
  quickFilter?: (trigger: ReactNode) => ReactNode;
  onHeightChange: (height: number) => void;
  onOpen: () => void;
  onClose: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const { isOpen, query, status, current, total, announcement } = finder;
  useLayoutEffect(() => {
    const element = root.current!;
    const measure = () => onHeightChange(element.offsetHeight || 52);
    measure();
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(measure)
        : null;
    observer?.observe(element);
    return () => {
      observer?.disconnect();
      onHeightChange(0);
    };
  }, [onHeightChange]);
  useLayoutEffect(() => {
    if (isOpen) field.current?.focus({ preventScroll: true });
  }, [isOpen]);
  const label = (part: Parameters<Messages["findLabel"]>[0]["part"]) =>
    messages.findLabel({ part, table });
  const position = current
    ? messages.findPosition({
        ordinal: current.ordinal,
        total,
        formattedOrdinal: decimal.format(current.ordinal),
        formattedTotal: total === null ? null : decimal.format(total),
      })
    : total === 0
      ? messages.findState({ state: "empty" })
      : status === "no-columns" ||
          status === "searching" ||
          status === "unavailable"
        ? messages.findState({ state: status })
        : "";
  const speech =
    announcement?.kind === "match"
      ? messages.findAnnouncement({
          position,
          row: announcement.row,
          formattedRow: decimal.format(announcement.row),
          column: labelForColumn(announcement.columnId),
          wrapped:
            announcement.wrapped === null
              ? null
              : announcement.wrapped === 1
                ? "start"
                : "end",
        })
      : announcement
        ? position
        : "";
  const canStep = total !== null && total > 1;
  // Disabling a focused native button blurs it to the document in Chromium.
  // Move focus within Find before applying disabled during a rescan.
  const [stepFocused, setStepFocused] = useState(false);
  if (!isOpen && stepFocused) setStepFocused(false);
  useLayoutEffect(() => {
    if (stepFocused && !canStep) field.current?.focus({ preventScroll: true });
  }, [canStep, stepFocused]);
  const stepProps = {
    disabled: !canStep && !stepFocused,
    onFocus: () => setStepFocused(true),
    onBlur: () => setStepFocused(false),
  };
  const trigger =
    !isOpen && showFind ? (
      <button
        type="button"
        data-pretable-find-open=""
        disabled={disabled}
        title={disabledReason}
        aria-description={disabledReason}
        onPointerDownCapture={
          disabled ? (event) => event.preventDefault() : undefined
        }
        onClick={onOpen}
      >
        <Lens />
        {label("open")}
      </button>
    ) : null;
  return (
    <div
      ref={root}
      data-pretable-find=""
      data-pretable-shared-dock={quickFilter ? "" : undefined}
    >
      {quickFilter ? quickFilter(trigger) : trigger}
      {isOpen && (
        <div
          role="search"
          aria-label={label("region")}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget))
              finder.dismiss();
          }}
          onMouseDown={(event) => {
            // Safari does not focus buttons on mouse activation. Move focus
            // within the region before the field can blur to the document.
            const button = (event.target as Element).closest("button");
            if (button) {
              event.preventDefault();
              button.focus({ preventScroll: true });
            }
          }}
          onKeyDown={(event) => {
            if (
              finder.composing ||
              event.nativeEvent.isComposing ||
              event.keyCode === 229
            )
              return;
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              onClose();
            } else if (
              event.key === "Enter" &&
              event.target === field.current
            ) {
              event.preventDefault();
              event.stopPropagation();
              finder.step(event.shiftKey ? -1 : 1);
            }
          }}
        >
          <div data-pretable-find-field="">
            <Lens />
            <input
              ref={field}
              type="text"
              value={query}
              aria-label={label("region")}
              placeholder={label("placeholder")}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              onChange={(event) => finder.setQuery(event.currentTarget.value)}
              onCompositionStart={() => finder.setComposing(true)}
              onCompositionEnd={(event) => {
                finder.setQuery(event.currentTarget.value);
                finder.setComposing(false);
              }}
            />
            {query && (
              <button
                type="button"
                aria-label={label("clear")}
                onClick={() => {
                  field.current?.focus({ preventScroll: true });
                  finder.setComposing(false);
                  finder.setQuery("");
                }}
              >
                <CloseIcon />
              </button>
            )}
          </div>
          <span
            data-pretable-find-position=""
            aria-hidden={status === "ready" ? true : undefined}
          >
            {position}
          </span>
          <div data-pretable-find-actions="">
            <button
              type="button"
              {...stepProps}
              aria-label={label("previous")}
              onClick={() => finder.step(-1)}
            >
              <ChevronDownIcon transform="rotate(180)" />
            </button>
            <button
              type="button"
              {...stepProps}
              aria-label={label("next")}
              onClick={() => finder.step(1)}
            >
              <ChevronDownIcon />
            </button>
            <span aria-hidden="true" />
            <button type="button" aria-label={label("close")} onClick={onClose}>
              <CloseIcon />
            </button>
          </div>
          <span
            className="pt-sr-only"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            {speech}
          </span>
        </div>
      )}
    </div>
  );
}

export function FindText({
  text,
  spans,
}: {
  text: string;
  spans: readonly FindSpan[];
}) {
  const parts: ReactNode[] = [];
  let offset = 0;
  for (const { start, end } of spans) {
    if (offset < start) parts.push(text.slice(offset, start));
    parts.push(<mark key={start}>{text.slice(start, end)}</mark>);
    offset = end;
  }
  if (offset < text.length) parts.push(text.slice(offset));
  return <span data-pretable-find-text="">{parts}</span>;
}
