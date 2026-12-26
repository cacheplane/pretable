import { createElement, useId } from "react";
import type { ExcelCell } from "./types";
import type { ExcelState } from "./controller";
import type { ExcelMessages } from "./messages";

function display(cell: ExcelCell, locale: string) {
  if (cell.kind === "blank") return "";
  if (cell.kind !== "number") return String(cell.value);
  const { value, format } = cell;
  if (!format || format.kind === "text") return String(value);
  if (format.kind === "date") {
    // The worksheet skips serial 60 for Excel's fictitious leap day.
    const offset = value - Number(value > 60);
    return new Date(Date.UTC(1899, 11, 31 + offset)).toISOString().slice(0, 10);
  }
  const digits = "digits" in format ? format.digits : 0;
  return value.toLocaleString(locale, {
    style: format.kind === "integer" ? "decimal" : format.kind,
    currency: format.kind === "currency" ? format.currency : undefined,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function Preview({
  state,
  messages: m,
  locale,
  dimensions,
  omitted,
}: {
  state: Extract<ExcelState, { phase: "review" }>;
  messages: ExcelMessages;
  locale: string;
  dimensions: string;
  omitted: string;
}) {
  const prefix = useId();
  const { layout, preview } = state;
  const { headerRows, totalColumns } = layout;
  const pivot = layout.view === "pivot";
  const tiers = preview.rows.slice(0, headerRows);
  const rowLabel =
    pivot || layout.totalRows > 0 || layout.rows > headerRows + state.records;
  const heading = (r: number, c: number) => prefix + "-" + r + "-" + c;
  const numeric = preview.columns.map((_, i) =>
    preview.cells.some((row) => row[i]?.kind === "number"),
  );

  function row(r: number) {
    const header = r < headerRows;
    const band = r < headerRows - 1;
    const total = r >= layout.rows - layout.totalRows;
    const cells = preview.cells[preview.rows.indexOf(r)]!;
    return (
      <tr key={r} data-band={band || undefined} data-total={total || undefined}>
        {cells.map((cell, i) => {
          const c = preview.columns[i]!;
          const label = rowLabel && c === 0;
          const Cell = header || label ? "th" : "td";
          const headers = tiers.map((tier) => heading(tier, c));
          if (rowLabel && c !== 0) headers.push(heading(r, 0));
          const sum = c >= layout.columns - totalColumns;
          return (
            <Cell
              key={c}
              id={header || label ? heading(r, c) : undefined}
              scope={header ? "col" : label ? "row" : undefined}
              headers={header ? undefined : headers.join(" ")}
              data-end={
                (!band && ((pivot && !label) || numeric[i])) || undefined
              }
              data-divider={
                (pivot &&
                  c > 0 &&
                  (c % totalColumns === 0 ||
                    preview.columns[i + 1] !== c + 1)) ||
                undefined
              }
              data-margin={sum || cell.margin || undefined}
              data-corner={
                (total && (sum || (!pivot && cell.kind === "number"))) ||
                undefined
              }
            >
              <span>{display(cell, locale)}</span>
            </Cell>
          );
        })}
      </tr>
    );
  }
  return (
    <div>
      <div className="pt-excel-line">
        <strong>{m.preview}</strong>
        <span dir="auto">{dimensions}</span>
      </div>
      {omitted && <div className="pt-excel-omitted">{m.omitted(omitted)}</div>}
      <div className="pt-excel-book">
        <div
          className="pt-excel-scroll"
          role="region"
          aria-label={m.preview}
          tabIndex={0}
        >
          <table
            aria-label={m.preview}
            data-labels={rowLabel || undefined}
            style={{ minWidth: preview.columns.length * 86 }}
          >
            <thead>{tiers.map(row)}</thead>
            <tbody>{preview.rows.slice(headerRows).map(row)}</tbody>
          </table>
        </div>
        <div className="pt-excel-strip">
          <span>{layout.name}</span>
          <small dir="auto">{m.worksheet}</small>
        </div>
      </div>
    </div>
  );
}
