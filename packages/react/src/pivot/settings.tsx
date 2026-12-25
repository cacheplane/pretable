import { createElement, useLayoutEffect, useRef } from "react";
import type {
  PretableMultiPivotConfig,
  PretablePivotMeasure,
} from "@pretable/core";
import {
  measureLabel,
  type Field,
  type PretablePivotMessages,
} from "./messages";
import { measuresOf, sameMeasure, type Pivot } from "./runtime";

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
  m: Required<PretablePivotMessages>;
  dismiss: () => void;
  drawer: boolean;
}
export function Settings({ pivot, fields, m, dismiss, drawer }: SettingsProps) {
  const { draft, change } = pivot;
  const { rows, columns } = draft;
  const measures = measuresOf(draft);
  const numbers = fields.filter((f) => f.numeric);
  const controls = useRef<HTMLFieldSetElement>(null);
  const focus = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (focus.current === null) return;
    controls.current
      ?.querySelectorAll<HTMLSelectElement>("[data-aggregation]")
      [focus.current]?.focus();
    focus.current = null;
  }, [draft]);
  const duplicates = measures.map((measure, index) =>
    measures.some((other, i) => i !== index && sameMeasure(measure, other)),
  );
  const report = pivot.report;
  const width = !report?.valid
    ? undefined
    : columns === report.config.columns
      ? report.columns.length
      : columns === report.config.rows
        ? report.rows.length
        : undefined;
  const conflict = !!rows && rows === columns;
  const valid =
    !conflict &&
    fields.some((f) => f.id === rows) &&
    fields.some((f) => f.id === columns) &&
    !duplicates.includes(true) &&
    measures.every(
      (measure) =>
        measure.kind === "count" || numbers.some((f) => f.id === measure.field),
    );
  const numericKinds = ["sum", "avg", "min", "max"] as const;
  function available(): PretablePivotMeasure | undefined {
    if (measures.length >= 4) return;
    if (!measures.some((measure) => measure.kind === "count"))
      return { kind: "count" };
    for (const { id: field } of numbers)
      for (const kind of numericKinds)
        if (!measures.some((measure) => sameMeasure(measure, { kind, field })))
          return { kind, field };
  }
  const next = available();
  function update(
    list: readonly PretablePivotMeasure[],
    index: number | null = null,
  ) {
    if (list.length < 1 || list.length > 4) return;
    focus.current = index;
    if (list.length === 1) change({ rows, columns, measure: list[0]! });
    else
      change({
        rows,
        columns,
        measures: list as PretableMultiPivotConfig["measures"],
      });
  }
  function move(from: number, to: number) {
    const list = [...measures];
    list.splice(to, 0, ...list.splice(from, 1));
    update(list, to);
  }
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
        <fieldset
          ref={controls}
          aria-label={m.values}
          disabled={pivot.pending === "apply"}
        >
          <div className="pt-pivot-line">
            <strong>{m.values}</strong>
            <button
              type="button"
              disabled={!next}
              onClick={() => {
                if (next) update([...measures, next], measures.length);
              }}
            >
              {m.addMeasure}
            </button>
          </div>
          <span className="pt-pivot-hint">{m.measureLimits}</span>
          {measures.map((measure, index) => {
            const name =
              measure.kind === "count"
                ? m.countRecords
                : measureLabel(
                    m,
                    (id) => numbers.find((f) => f.id === id)?.label ?? m.choose,
                    measure,
                  );
            const replace = (value: PretablePivotMeasure) =>
              update(measures.map((item, i) => (i === index ? value : item)));
            return (
              <div
                className="pt-pivot-measure"
                key={index}
                role="group"
                aria-label={name}
              >
                <label>
                  <span>{m.measure}</span>
                  <select
                    data-aggregation=""
                    value={measure.kind}
                    aria-invalid={duplicates[index]}
                    onChange={(event) => {
                      const kind = event.target
                        .value as PretablePivotMeasure["kind"];
                      replace(
                        kind === "count"
                          ? { kind }
                          : {
                              kind,
                              field:
                                measure.kind === "count"
                                  ? (numbers[0]?.id ?? "")
                                  : measure.field,
                            },
                      );
                    }}
                  >
                    <option value="count">{m.countRecords}</option>
                    {numericKinds.map((kind) => (
                      <option
                        key={kind}
                        disabled={!numbers.length}
                        value={kind}
                      >
                        {m[kind]}
                      </option>
                    ))}
                  </select>
                </label>
                {measure.kind !== "count" &&
                  select(
                    m.field,
                    numbers,
                    measure.field,
                    (field) => replace({ ...measure, field }),
                    duplicates[index],
                  )}
                <div className="pt-pivot-order">
                  <button
                    type="button"
                    disabled={!index}
                    aria-label={m.moveUp(name)}
                    title={m.moveUp(name)}
                    onClick={() => move(index, index - 1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    disabled={index === measures.length - 1}
                    aria-label={m.moveDown(name)}
                    title={m.moveDown(name)}
                    onClick={() => move(index, index + 1)}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    disabled={measures.length === 1}
                    aria-label={m.removeMeasure(name)}
                    title={m.removeMeasure(name)}
                    onClick={() =>
                      update(
                        measures.filter((_, i) => i !== index),
                        Math.min(index, measures.length - 2),
                      )
                    }
                  >
                    ×
                  </button>
                </div>
              </div>
            );
          })}
          {duplicates.includes(true) && (
            <span role="alert">{m.duplicateMeasure}</span>
          )}
          {width !== undefined && (
            <span className="pt-pivot-hint" role="status">
              {m.projectedWidth(width * measures.length, measures.length)}
            </span>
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
