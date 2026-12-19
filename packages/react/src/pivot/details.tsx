import {
  createElement,
  type ReactElement,
  Fragment,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type {
  PretablePivotDetailResult,
  PretablePivotCell,
  PretablePivotReport,
  PretablePivotRequest,
} from "@pretable/core";
import type { PretablePivotMessages } from "./messages";
import { Modal } from "./modal";

export interface Target {
  r: number;
  c: number;
  row: string | null;
  column: string | null;
  address: string;
}
export interface Inspection extends Target {
  owner: PretablePivotReport;
  name: string;
}
interface DetailsProps {
  liveRegion: ReactElement | null;
  inspection: Inspection;
  current: PretablePivotReport | undefined;
  fields: readonly string[];
  numeric: ReadonlySet<string>;
  title: string;
  measure: string;
  value: (cell: PretablePivotCell) => string;
  label: (id: string) => string;
  filter: string;
  m: PretablePivotMessages;
  dismiss: () => void;
  reopen: () => void;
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
  label,
  filter,
  m,
  dismiss,
  reopen,
}: DetailsProps) {
  const { row, column, owner, name, address } = inspection;
  const active = current === owner && owner.valid;
  const cell = current?.lookup(row, column);
  const canReopen = cell?.address === address && cell.matchCount > 0;
  return (
    <Modal name={active ? name : m.details} dismiss={dismiss}>
      <div className="pt-pivot-line">
        <h3>{active ? title : m.details}</h3>
        <button type="button" aria-label={m.close} onClick={dismiss}>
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

function Records({
  inspection,
  fields,
  numeric,
  label,
  m,
}: Pick<DetailsProps, "inspection" | "fields" | "numeric" | "label" | "m">) {
  const [result, setResult] = useState<PretablePivotDetailResult>();
  const pending = useRef<
    PretablePivotRequest<PretablePivotDetailResult> | undefined
  >(undefined);
  function load(request: PretablePivotRequest<PretablePivotDetailResult>) {
    pending.current = request;
    void request.finished.then((page) => {
      if (pending.current === request) setResult(page);
      else if (page.status === "ready") page.close();
    });
  }
  useLayoutEffect(() => {
    const { owner, row, column } = inspection;
    load(owner.details(row, column));
    return () => {
      pending.current?.cancel();
      pending.current = undefined;
    };
  }, [inspection]);
  useLayoutEffect(
    () => () => {
      if (result?.status === "ready" && result.valid) result.close();
    },
    [result],
  );
  if (!result) return <p role="status">{m.preparing}</p>;
  if (result.status !== "ready")
    return <p role="alert">{m.failure(result.reason)}</p>;
  const { records, previous, next, start } = result;
  return (
    <>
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
      {(previous || next) && (
        <div className="pt-pivot-line">
          <button
            type="button"
            disabled={!previous}
            onClick={() => {
              if (previous) {
                setResult(undefined);
                load(previous());
              }
            }}
          >
            {m.previous}
          </button>
          <span role="status">
            {start + 1}–{start + records.length}
          </span>
          <button
            type="button"
            disabled={!next}
            onClick={() => {
              if (next) {
                setResult(undefined);
                load(next());
              }
            }}
          >
            {m.next}
          </button>
        </div>
      )}
    </>
  );
}
