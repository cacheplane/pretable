import {
  createElement,
  Fragment,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import type { PretableRowId as Id } from "@pretable/core";
import type { ValueFormatterRegistry } from "../value-formatting";
import type { BatchEntry } from "./session";
import type { BatchView } from "./use-batch-edit";
import { batchInteractions, formatBatchValue } from "./use-batch-edit";

export function BatchLayout<Row extends object>({
  batch,
  formatters,
  columnName,
  children,
  enabled,
}: {
  batch: BatchView<Row>;
  formatters: ValueFormatterRegistry;
  columnName: (id: string) => string;
  children: ReactNode;
  enabled: boolean;
}) {
  const { controller, state, review, active, entries, busy, label } = batch;
  const handle = controller!.handle;
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  const [confirm, setConfirm] = useState(false);
  const count = state.draftCount;
  const locked = state.phase === "checking" || state.phase === "publishing";
  const confirming = confirm && active && !locked && count > 0;
  const previous = useRef({ review: false, confirming: false, busy: false });
  useLayoutEffect(() => {
    const prev = previous.current;
    const action = (name: string) =>
      controls.current
        ?.querySelector<HTMLElement>(
          '[data-pretable-batch-action="' + name + '"]',
        )
        ?.focus();
    if (confirming && !prev.confirming) action("keep");
    else if (state.phase === "checking" && !prev.busy) action("cancel");
    else if (review && (!prev.review || prev.busy)) {
      (
        heading.current?.parentElement?.querySelector<HTMLElement>(
          "[data-pretable-batch-issue]",
        ) ?? heading.current
      )?.focus();
    } else if (active && prev.confirming && !confirming) action("discard");
    else if (active && prev.review && !review && !busy)
      action(count ? "review" : "done");
    previous.current = { review, confirming, busy };
  }, [active, review, busy, count, confirming, state.phase]);
  const rows = new Map<string, Set<Id>>();
  for (const entry of entries) {
    const ids = rows.get(entry.rowLabel) ?? new Set<Id>();
    ids.add(entry.rowId);
    rows.set(entry.rowLabel, ids);
  }
  function renderEntry(entry: BatchEntry<Id>, index: number) {
    const {
      rowId,
      columnId,
      rowLabel,
      issue,
      hidden,
      original,
      value,
      current,
    } = entry;
    const values = [
      original,
      value,
      ...(issue === "conflict" ? [current] : []),
    ];
    const formatted = values.map((v) =>
      formatBatchValue(batch, formatters, columnId, v),
    );
    const [old, draft, now] = formatted.map((f, i) =>
      formatted.some(
        (other, j) => f === other && !Object.is(values[i], values[j]),
      )
        ? f + " (" + String(values[i]) + ")"
        : f,
    );
    const names = rows.get(rowLabel)!;
    const name =
      names.size === 1
        ? rowLabel
        : rowLabel + " · " + label("entry", [...names].indexOf(rowId) + 1);
    const title = columnName(columnId);
    const matching = batch.ctx.grant!.columnIds.filter(
      (id) => columnName(id) === title,
    );
    const caption =
      name +
      " · " +
      title +
      (matching.length > 1
        ? " · " + label("columnOrdinal", matching.indexOf(columnId) + 1)
        : "");
    const conflict = issue === "conflict";
    const problem = entry.validationIssue ?? issue;
    const first = entries.findIndex((e) => e.rowId === rowId) === index;
    return (
      <li key={JSON.stringify([rowId, columnId])}>
        <button
          type="button"
          data-pretable-batch-locate=""
          aria-label={
            caption +
            ". " +
            label("before") +
            " " +
            old +
            ". " +
            label("after") +
            " " +
            draft
          }
          aria-disabled={!!hidden || busy}
          aria-describedby={hidden ? id + "-hidden-" + index : undefined}
          onClick={() => controller?.locate(entry)}
        >
          <strong>{caption}</strong>
          <span data-pretable-batch-values="">
            <s>{old}</s>
            <span> → </span>
            <b>{draft}</b>
          </span>
        </button>
        <button
          type="button"
          data-pretable-batch-revert=""
          aria-label={label("revert") + " " + caption}
          disabled={busy}
          onClick={() => handle.revert(rowId, columnId)}
        >
          {label("revert")}
        </button>
        {hidden && (
          <span data-pretable-batch-hidden="" id={id + "-hidden-" + index}>
            {label(hidden)}
          </span>
        )}
        {problem && (
          <div data-pretable-batch-issue="" tabIndex={-1}>
            {conflict && <strong>{label("conflict")} </strong>}
            {conflict && <span>{label("current", undefined, now)} </span>}
            {problem !== "conflict" && (
              <span>{entry.message ?? label(problem)}</span>
            )}
            {conflict && first && (
              <div data-pretable-batch-recovery="">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => controller?.useCurrent(rowId)}
                >
                  {label("useCurrent")}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void controller?.reapply(rowId)}
                >
                  {label("reapply")}
                </button>
              </div>
            )}
          </div>
        )}
      </li>
    );
  }
  return (
    <div
      data-pretable-batch={state.phase}
      {...batchInteractions(controller)}
      onBlurCapture={(event) => {
        if (
          event.relatedTarget instanceof Node &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          controller?.stopNavigation();
      }}
      onKeyDown={(e) => {
        if (
          e.defaultPrevented ||
          e.key !== "Escape" ||
          e.nativeEvent.isComposing ||
          e.nativeEvent.keyCode === 229 ||
          (e.target instanceof Element &&
            e.target.closest("input,textarea,[role=dialog]"))
        )
          return;
        if (confirming) setConfirm(false);
        else if (state.phase === "checking") handle.cancel();
        else if (review) handle.review(false);
        else return;
        e.preventDefault();
      }}
    >
      <div data-pretable-batch-layout="">
        <div data-pretable-batch-report="">{children}</div>
        {review && (
          <aside
            data-pretable-batch-review=""
            aria-label={label("panel")}
            id={id}
          >
            <h3 ref={heading} tabIndex={-1}>
              {label("heading", count)}
              {state.hiddenCount > 0 && (
                <>
                  {" "}
                  <span>{label("hidden", state.hiddenCount)}</span>
                </>
              )}
            </h3>
            <ol>{entries.map(renderEntry)}</ol>
          </aside>
        )}
      </div>
      <div
        ref={controls}
        data-pretable-batch-tools=""
        role="group"
        aria-label={label("editing")}
      >
        <span data-pretable-batch-info="">
          {confirming
            ? label("question", count)
            : state.phase === "checking"
              ? label("checking", count)
              : busy
                ? label("publishing")
                : batch.failure ||
                  batch.notice ||
                  (active ? label("hint") : label("intro"))}
          {active && !confirming && !busy && <span> {label("output")}</span>}
          {active && !review && state.hiddenCount > 0 && (
            <>
              {" "}
              <span>{label("hidden", state.hiddenCount)}</span>
            </>
          )}
        </span>
        <div data-pretable-batch-actions="">
          {!active ? (
            <button
              type="button"
              data-pretable-batch-action="start"
              disabled={!enabled}
              aria-description={!enabled ? label("unavailable") : undefined}
              onClick={() => {
                setConfirm(false);
                handle.start();
              }}
            >
              {label("start")}
            </button>
          ) : locked ? (
            state.phase === "checking" && (
              <button
                type="button"
                data-pretable-batch-action="cancel"
                onClick={handle.cancel}
              >
                {label("cancel")}
              </button>
            )
          ) : !count ? (
            <button
              type="button"
              data-pretable-batch-action="done"
              onClick={() => handle.discard()}
            >
              {label("done")}
            </button>
          ) : confirming ? (
            <>
              <button
                type="button"
                data-pretable-batch-action="keep"
                onClick={() => setConfirm(false)}
              >
                {label("keep")}
              </button>
              <button
                type="button"
                data-pretable-batch-action="confirm"
                onClick={() => {
                  setConfirm(false);
                  handle.discard();
                }}
              >
                {label("confirm")}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                data-pretable-batch-action="review"
                aria-expanded={review}
                aria-controls={review ? id : undefined}
                onClick={() => handle.review(!review)}
              >
                {label(review ? "close" : "review", count)}
              </button>
              <button
                type="button"
                data-pretable-batch-action="discard"
                onClick={() => setConfirm(true)}
              >
                {label("discard")}
              </button>
              <button
                type="button"
                data-pretable-batch-action="save"
                disabled={busy || !batch.ctx.ready}
                onClick={() => void handle.save()}
              >
                {label(batch.acknowledged ? "saveAll" : "save", count)}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
