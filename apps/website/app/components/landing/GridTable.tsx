import type { ReactNode } from "react";

import { cx } from "../ui";

export interface GridTableProps {
  /** Accessible name of the table. */
  label: string;
  /** Shown below the table. */
  caption?: ReactNode;
  /** The first is the row-heading column. */
  columns: readonly string[];
  rows: readonly {
    heading: ReactNode;
    /** Stable React key. */
    id: string;
    cells: readonly ReactNode[];
  }[];
  /** Sets the cells on the right, with digits of even width. For measurements. */
  numeric?: boolean;
  /** Columns of a numeric table that hold words instead. */
  textColumns?: readonly string[];
  className?: string;
}

/**
 * Marks the best value in its row or column: a tint behind ink at weight 600.
 * The negative margin keeps its digits in line with unmarked ones, and
 * GridTable leaves room for the tint at the table's right edge.
 */
export function Best({ children }: { children: ReactNode }) {
  return (
    <strong
      className="-mx-2 inline-block rounded-input bg-accent-tint px-2 font-semibold text-ink"
      data-best=""
    >
      {children}
    </strong>
  );
}

/**
 * Which of `scores` are best, lowest first. A score is a number or a list
 * compared item by item, and `null` never wins. Ties all win.
 */
export function bestOf(
  scores: readonly (number | readonly number[] | null)[],
): boolean[] {
  const list = (score: number | readonly number[]) =>
    typeof score === "number" ? [score] : score;
  const compare = (a: readonly number[], b: readonly number[]) => {
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return a[i]! - b[i]!;
    }
    return 0;
  };
  let best: readonly number[] | null = null;
  for (const score of scores) {
    if (score === null) continue;
    if (best === null || compare(list(score), best) < 0) best = list(score);
  }
  return scores.map(
    (score) =>
      score !== null && best !== null && compare(list(score), best) === 0,
  );
}

/**
 * A hairline table. Below 768px each row becomes a block: its heading, then one
 * line per column with the column's name on the left, so nothing scrolls
 * sideways. The roles are written out because browsers drop them from a table
 * whose `display` changes.
 */
export function GridTable({
  label,
  caption,
  columns,
  rows,
  numeric = false,
  textColumns = [],
  className,
}: GridTableProps) {
  const isNumber = (column: string) => numeric && !textColumns.includes(column);
  // Room for the tint of a `Best` value where digits meet the table's edge: in
  // the last column, and in every cell of a stacked row. It pads the unmarked
  // cells and the heading too, so they stay in line.
  const edge = (index: number) =>
    index === columns.length - 1 && isNumber(columns[index]!) && "md:pr-2";
  return (
    <figure className={cx("min-w-0", className)}>
      <table
        aria-label={label}
        className="block w-full table-fixed border-b border-rule text-left text-ui md:table"
        role="table"
      >
        <colgroup className="hidden md:table-column-group">
          <col className="w-[22%]" />
          {columns.slice(1).map((column) => (
            <col
              className={numeric && !isNumber(column) ? "w-[30%]" : undefined}
              key={column}
            />
          ))}
        </colgroup>
        <thead className="max-md:sr-only" role="rowgroup">
          <tr role="row">
            {columns.map((column, index) => (
              <th
                className={cx(
                  "py-3 align-bottom font-semibold",
                  index > 0 &&
                    (isNumber(column)
                      ? "pl-6 text-right"
                      : numeric
                        ? "pl-12"
                        : "pl-6"),
                  edge(index),
                )}
                key={column}
                role="columnheader"
                scope="col"
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="block md:table-row-group" role="rowgroup">
          {rows.map(({ id, heading, cells }) => (
            <tr
              className="block border-t border-rule py-4 md:table-row md:py-0"
              key={id}
              role="row"
            >
              <th
                className="block pb-2 align-top font-semibold md:table-cell md:py-4"
                role="rowheader"
                scope="row"
              >
                {heading}
              </th>
              {cells.map((cell, index) => {
                const column = columns[index + 1]!;
                const number = isNumber(column);
                return (
                  <td
                    className={cx(
                      "flex items-baseline gap-4 py-1 align-top text-secondary md:table-cell md:py-4",
                      "stacked-label",
                      numeric &&
                        "max-md:justify-between max-md:pr-2 max-md:text-right",
                      number && "tabular-nums md:text-right",
                      numeric && !number ? "md:pl-12" : "md:pl-6",
                      edge(index + 1),
                    )}
                    data-label={column}
                    key={column}
                    role="cell"
                  >
                    <span className="min-w-0 max-md:text-balance">{cell}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {caption ? (
        <figcaption className="mt-4 max-w-[80ch] text-caption text-pretty text-muted">
          {caption}
        </figcaption>
      ) : null}
    </figure>
  );
}
