import {
  createElement,
  type ReactElement,
  type RefObject,
  Fragment,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type {
  PretablePivotDetailResult,
  PretablePivotDetailPage,
  PretablePivotCell,
  PretablePivotRequest,
} from "@pretable/core";
import type { PretablePivotMessages } from "./messages";
import type { PivotReport } from "./runtime";
import { resolveTarget, type Target } from "./position";
import { Modal } from "./modal";

export interface Inspection extends Target {
  owner: PivotReport;
  name: string;
}

interface DetailsProps {
  liveRegion: ReactElement | null;
  inspection: Inspection;
  current: PivotReport | undefined;
  fields: readonly string[];
  numeric: ReadonlySet<string>;
  title: string;
  measure: string;
  value: (cell: PretablePivotCell) => string;
  formatNumber: (value: number) => string;
  label: (id: string) => string;
  filter: string;
  m: PretablePivotMessages;
  dismiss: () => void;
  reopen: () => void;
}

// Removing or disabling a focused control can leave focus on the document.
// Never override a deliberate move to another control while a page loads.
function recoverFocus(button: HTMLButtonElement | null) {
  if (!button) return;
  const { activeElement, body } = button.ownerDocument;
  if (activeElement === body || activeElement?.matches("button:disabled"))
    button.focus();
}

export function Details({
  liveRegion,
  inspection,
  current,
  fields,
  numeric,
  title,
  measure,
  value,
  formatNumber,
  label,
  filter,
  m,
  dismiss,
  reopen,
}: DetailsProps) {
  const { owner, name } = inspection;
  const active = current === owner && owner.valid;
  const cell = current && resolveTarget(current, inspection)?.cell;
  const canReopen = !!cell?.matchCount;
  const close = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    recoverFocus(close.current);
  }, [active, canReopen]);
  return (
    <Modal name={active ? name : m.details} dismiss={dismiss}>
      <div className="pt-pivot-line">
        <h3>{active ? title : m.details}</h3>
        <button
          ref={close}
          type="button"
          aria-label={m.close}
          onClick={dismiss}
        >
          ×
        </button>
      </div>
      {active && cell ? (
        <>
          <div className="pt-pivot-result">
            <div>
              <span>{measure}</span>
              <strong>{value(cell)}</strong>
            </div>
            <span>{m.counts(cell.matchCount, cell.contributorCount)}</span>
          </div>
          <p>
            {m.filters} · {filter}
          </p>
          <Records
            inspection={inspection}
            close={close}
            formatNumber={formatNumber}
            fields={fields}
            numeric={numeric}
            label={label}
            m={m}
          />
        </>
      ) : (
        <>
          <p role="status">{m.stale}</p>
          {canReopen && (
            <button type="button" onClick={reopen}>
              {m.reopen}
            </button>
          )}
        </>
      )}
      {liveRegion}
    </Modal>
  );
}

type RecordFields = Pick<DetailsProps, "fields" | "numeric" | "label" | "m">;

function Records({
  inspection,
  close,
  formatNumber,
  ...fields
}: RecordFields &
  Pick<DetailsProps, "inspection" | "formatNumber"> & {
    close: RefObject<HTMLButtonElement | null>;
  }) {
  const { m } = fields;
  const pager = useRef<HTMLDivElement>(null);
  // Keep only the direction while paging. The old page has been retired,
  // but the initiating button must remain focusable until its replacement arrives.
  const [result, setResult] = useState<
    PretablePivotDetailResult | "previous" | "next"
  >();
  const owned = useRef<
    | PretablePivotRequest<PretablePivotDetailResult>
    | PretablePivotDetailPage
    | undefined
  >(undefined);
  function load(request: PretablePivotRequest<PretablePivotDetailResult>) {
    owned.current = request;
    void request.finished.then((page) => {
      if (owned.current !== request) {
        if (page.status === "ready") page.close();
        return;
      }
      // Escape can unmount Records before React commits this update.
      owned.current = page.status === "ready" ? page : undefined;
      setResult(page);
    });
  }
  const { owner, row, column, measureKey } = inspection;
  useLayoutEffect(() => {
    load(
      "measures" in owner
        ? owner.details(row, column, measureKey!)
        : owner.details(row, column),
    );
    return () => {
      const handle = owned.current;
      owned.current = undefined;
      if (handle && "cancel" in handle) handle.cancel();
      else handle?.close();
    };
  }, [owner, row, column, measureKey]);
  const settled = typeof result === "object" ? result : undefined;
  const page = settled?.status === "ready" ? settled : undefined;
  useLayoutEffect(() => {
    if (result)
      recoverFocus(
        pager.current?.querySelector("button:enabled") ?? close.current,
      );
  }, [result, close]);

  if (!result) return <p role="status">{m.preparing}</p>;
  if (settled && settled.status !== "ready")
    return <p role="alert">{m.failure(settled.reason)}</p>;

  function move(direction: "previous" | "next") {
    const request = page?.[direction]?.();
    if (!request) return;
    setResult(direction);
    load(request);
  }
  return (
    <>
      {page && <RecordTable key={page.start} page={page} {...fields} />}
      {(!page || page.previous || page.next) && (
        <div className="pt-pivot-line" ref={pager}>
          <button
            type="button"
            disabled={!page?.previous && result !== "previous"}
            aria-disabled={result === "previous" || undefined}
            onClick={() => move("previous")}
          >
            {m.previous}
          </button>
          <span role="status" aria-atomic="true" aria-label={m.details}>
            {page
              ? formatNumber(page.start + 1) +
                "–" +
                formatNumber(page.start + page.records.length)
              : m.preparing}
          </span>
          <button
            type="button"
            disabled={!page?.next && result !== "next"}
            aria-disabled={result === "next" || undefined}
            onClick={() => move("next")}
          >
            {m.next}
          </button>
        </div>
      )}
    </>
  );
}

function RecordTable({
  page: { records, start },
  fields,
  numeric,
  label,
  m,
}: RecordFields & { page: PretablePivotDetailPage }) {
  return (
    <div
      className="pt-pivot-records"
      role="region"
      aria-label={m.details}
      tabIndex={0}
    >
      <table aria-label={m.details}>
        <thead>
          <tr>
            {fields.map((id) => (
              <th data-number={numeric.has(id) ? "" : undefined} key={id}>
                {label(id)}
              </th>
            ))}
            <th>{m.contribution}</th>
          </tr>
        </thead>
        <tbody>
          {records.map((record, index) => (
            <tr key={start + index}>
              {fields.map((id) => (
                <td data-number={numeric.has(id) ? "" : undefined} key={id}>
                  {String(record.values[id] ?? m.blank)}
                </td>
              ))}
              <td>
                {record.contributes
                  ? m.included
                  : record.reason === "nan"
                    ? m.nan
                    : record.reason === "non-numeric"
                      ? m.nonNumeric
                      : m.missing}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
