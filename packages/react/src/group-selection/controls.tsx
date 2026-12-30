import { createElement, useLayoutEffect, useRef } from "react";
import type { PretableRowId } from "@pretable/core";
import { usePretableComponents } from "../components/context";
import type { CheckLabel, PretableCheckedRows } from "./use-checked-rows";

export function MatchingCheckbox({
  kind,
  name,
  description,
  checked,
  total,
  disabled,
  toggle,
}: {
  kind: "leaf" | "group" | "all";
  name: string;
  description: string;
  checked: number;
  total: number;
  disabled: boolean;
  toggle: (shift: boolean) => void;
}) {
  const { Checkbox } = usePretableComponents();
  return (
    <Checkbox
      site={kind === "all" ? "row-select-all" : "row-select"}
      aria-label={name}
      aria-description={description}
      aria-keyshortcuts={kind === "all" ? undefined : "Shift+Space"}
      data-pretable-group-check={kind === "group" ? "" : undefined}
      data-pretable-matching-check=""
      data-pretable-row-select={kind === "leaf" ? "true" : undefined}
      data-pretable-row-select-all={kind === "all" ? "true" : undefined}
      checked={!checked ? false : checked === total ? true : "mixed"}
      disabled={disabled || !total}
      tabIndex={-1}
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        event.stopPropagation();
        if (event.shiftKey) {
          event.preventDefault();
          toggle(true);
        }
      }}
      onCheckedChange={() => toggle(false)}
    />
  );
}

export function CheckControls<Id extends PretableRowId>({
  checks,
  header,
  label,
  clear,
  all,
  cancel,
  progress,
  message,
  speech,
  onHeightChange,
}: {
  checks: PretableCheckedRows<Id> | undefined;
  header: boolean;
  label: CheckLabel;
  clear: () => void;
  all: () => void;
  cancel: () => boolean;
  progress?: string;
  message?: string;
  speech?: string;
  onHeightChange: (height: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const active = el.ownerDocument.activeElement;
    trigger.current =
      progress &&
      active instanceof HTMLElement &&
      active !== el.ownerDocument.body
        ? active
        : null;
  }, [progress]);
  function cancelAndRestore() {
    const el = ref.current!;
    if (!cancel()) return false;
    if (el.contains(el.ownerDocument.activeElement)) {
      const target = trigger.current?.isConnected
        ? trigger.current
        : el.querySelector("button");
      target?.focus({ preventScroll: true });
    }
    return true;
  }
  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => onHeightChange(el.offsetHeight || 48);
    measure();
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(measure);
    observer?.observe(el);
    return () => {
      observer?.disconnect();
      onHeightChange(0);
    };
  }, [onHeightChange]);
  const { busy, checked, matching, collapsed, total } = checks ?? {
    busy: true,
    checked: 0,
    matching: 0,
    collapsed: 0,
    total: 0,
  };
  const status = label({ part: "status", checked, matching, collapsed, total });
  const detail =
    message || (!busy && !total ? label({ part: "none" }) : undefined);
  return (
    <div
      ref={ref}
      data-pretable-checks=""
      onKeyDown={(event) => {
        if (event.key === "Escape" && cancelAndRestore())
          event.preventDefault();
      }}
    >
      <span data-pretable-checks-status="">
        <span dir="auto">
          {progress || (!checks || busy ? label({ part: "busy" }) : status)}
        </span>
      </span>
      <div data-pretable-checks-actions="">
        {header && (
          <button
            dir="auto"
            type="button"
            aria-disabled={busy || !total}
            onClick={() => {
              if (!busy && total) all();
            }}
          >
            {label({ part: "all", remove: !!total && matching === total })}
          </button>
        )}
        <button
          dir="auto"
          type="button"
          aria-disabled={busy || !checked}
          onClick={() => {
            if (!busy && checked) clear();
          }}
        >
          {label({ part: "clear" })}
        </button>
        {progress && (
          <button dir="auto" type="button" onClick={cancelAndRestore}>
            {label({ part: "cancel" })}
          </button>
        )}
      </div>
      {detail && (
        <span dir="auto" data-pretable-checks-detail="">
          {detail}
        </span>
      )}
      <span className="pt-sr-only" aria-live="polite" aria-atomic="true">
        {speech}
      </span>
    </div>
  );
}
