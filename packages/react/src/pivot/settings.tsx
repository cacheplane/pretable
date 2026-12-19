import { createElement } from "react";
import type { PretablePivotMeasure } from "@pretable/core";
import type { Field, PretablePivotMessages } from "./messages";
import type { Pivot } from "./runtime";

export function PivotIcon() {
  return (
    <svg
      data-pretable-icon=""
      viewBox="0 0 16 16"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 13V3h9m-2-2 2 2-2 2M1 11l2 2 2-2" />
      <rect x="8" y="8" width="6" height="6" rx="1" />
    </svg>
  );
}

interface SettingsProps {
  pivot: Pivot;
  fields: readonly Field[];
  m: PretablePivotMessages;
  dismiss: () => void;
  drawer: boolean;
}
export function Settings({ pivot, fields, m, dismiss, drawer }: SettingsProps) {
  const { draft, change } = pivot;
  const { rows, columns, measure } = draft;
  const numbers = fields.filter((f) => f.numeric);
  const conflict = !!rows && rows === columns;
  const valid =
    !conflict &&
    fields.some((f) => f.id === rows) &&
    fields.some((f) => f.id === columns) &&
    (measure.kind === "count" || numbers.some((f) => f.id === measure.field));
  function select(
    label: string,
    options: readonly Field[],
    value: string,
    set: (id: string) => void,
    invalid = false,
  ) {
    return (
      <label>
        <span>{label}</span>
        <select
          value={value}
          aria-invalid={invalid}
          onChange={(event) => set(event.target.value)}
        >
          <option value="" disabled>
            {m.choose}
          </option>
          {options.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <div data-pretable-pivot="settings">
      {drawer && (
        <div className="pt-pivot-line">
          <strong>{m.settings}</strong>
          <button type="button" onClick={dismiss} aria-label={m.close}>
            ×
          </button>
        </div>
      )}
      <div className="pt-pivot-controls">
        <fieldset disabled={pivot.pending === "apply"}>
          <div className="pt-pivot-line">
            <strong>{m.layout}</strong>
            <button
              type="button"
              onClick={() => change({ ...draft, rows: columns, columns: rows })}
            >
              {m.swap}
            </button>
          </div>
          {select(m.rows, fields, rows, (id) => change({ ...draft, rows: id }))}
          {select(
            m.columns,
            fields,
            columns,
            (id) => change({ ...draft, columns: id }),
            conflict,
          )}
          {conflict && <span role="alert">{m.different}</span>}
        </fieldset>
        <fieldset disabled={pivot.pending === "apply"}>
          <strong>{m.values}</strong>
          <label>
            <span>{m.measure}</span>
            <select
              value={measure.kind}
              onChange={(event) => {
                const kind = event.target.value as PretablePivotMeasure["kind"];
                change({
                  ...draft,
                  measure:
                    kind === "count"
                      ? { kind }
                      : {
                          kind,
                          field:
                            measure.kind === "count"
                              ? (numbers[0]?.id ?? "")
                              : measure.field,
                        },
                });
              }}
            >
              {(["count", "avg", "sum", "min", "max"] as const).map((kind) => (
                <option
                  key={kind}
                  disabled={kind !== "count" && !numbers.length}
                  value={kind}
                >
                  {m[kind]}
                </option>
              ))}
            </select>
          </label>
          {measure.kind !== "count" &&
            select(m.field, numbers, measure.field, (id) =>
              change({ ...draft, measure: { ...measure, field: id } }),
            )}
        </fieldset>
      </div>
      {drawer && pivot.failure && (
        <div className="pt-pivot-drawer-error" role="alert">
          {m.failure(pivot.failure)}
        </div>
      )}
      <div className="pt-pivot-actions">
        <button
          type="button"
          onClick={() => {
            pivot.discard();
            dismiss();
          }}
        >
          {m.cancel}
        </button>
        <button
          type="button"
          data-primary=""
          disabled={!valid || !pivot.dirty || pivot.pending === "apply"}
          onClick={pivot.apply}
        >
          {m.apply}
        </button>
      </div>
    </div>
  );
}
