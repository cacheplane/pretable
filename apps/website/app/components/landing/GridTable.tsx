import type { ReactNode } from "react";

import { cx } from "../ui";

export interface GridTableProps {
  /** Names the table and its scroll region. Shown below as the caption. */
  label: string;
  caption?: ReactNode;
  /** The first is the row-heading column. */
  columns: readonly string[];
  rows: readonly {
    heading: ReactNode;
    /** Stable React key. */
    id: string;
    cells: readonly ReactNode[];
  }[];
  /** Sets the cells in mono with even digits. For measurements. */
  numeric?: boolean;
  className?: string;
}

/**
 * A hairline table. On narrow screens it scrolls sideways inside its own
 * region, with the row headings held in place.
 */
export function GridTable({
  label,
  caption,
  columns,
  rows,
  numeric = false,
  className,
}: GridTableProps) {
  return (
    <figure className={cx("min-w-0", className)}>
      <div
        aria-label={label}
        className="overflow-x-auto"
        role="region"
        tabIndex={0}
      >
        <table className="w-full min-w-[840px] table-fixed border-b border-rule text-left text-ui">
          <colgroup>
            <col className="w-36 md:w-[22%]" />
            {columns.slice(1).map((column) => (
              <col key={column} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {columns.map((column, index) => (
                <th
                  className={cx(
                    "py-3 pr-4 align-bottom font-semibold",
                    index === 0 && "sticky left-0 bg-page",
                  )}
                  key={column}
                  scope="col"
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ id, heading, cells }) => (
              <tr className="border-t border-rule" key={id}>
                <th
                  className="sticky left-0 bg-page py-4 pr-4 align-top font-semibold"
                  scope="row"
                >
                  {heading}
                </th>
                {cells.map((cell, index) => (
                  <td
                    className={cx(
                      "py-4 pr-4 align-top text-secondary",
                      numeric && "font-mono text-code tabular-nums",
                    )}
                    key={columns[index + 1]}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {caption ? (
        <figcaption className="mt-4 max-w-[80ch] text-caption text-muted">
          {caption}
        </figcaption>
      ) : null}
    </figure>
  );
}
