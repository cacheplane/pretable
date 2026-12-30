import {
  Children,
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";

import { cx } from "../../ui/cx";
import { ScrollRegion } from "./ScrollRegion";

type Parent = ReactElement<{ children?: ReactNode; [prop: string]: unknown }>;

const elementsOf = (node: ReactNode): Parent[] =>
  Children.toArray(node).filter(isValidElement) as Parent[];

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  return isValidElement<{ children?: ReactNode }>(node)
    ? textOf(node.props.children)
    : "";
}

const rowsOf = (section: Parent | undefined): Parent[] =>
  section ? elementsOf(section.props.children) : [];

const PROP_COLUMNS = "Prop,Type,Default,Description";

/**
 * A Markdown table in a scroll region.
 *
 * On a phone, a table of three or more columns stacks: each row becomes a block
 * and each value sits beside its column's heading, which every body cell
 * carries as `data-label`. API reference pages stack every table. See
 * `.docs-table-stack` in docs-content.css. A table of props, whose types are too
 * long for a column, sets each row on two lines at every width. Stacking sets `display` on table
 * elements, and browsers drop table semantics when that happens, so the roles
 * are written out.
 */
export function Table({ children }: { children?: ReactNode }) {
  const sections = elementsOf(children);
  const head = sections.find(({ type }) => type === "thead");
  const labels = rowsOf(head)
    .flatMap((row) => elementsOf(row.props.children))
    .map((cell) => textOf(cell.props.children).trim());

  return (
    <ScrollRegion
      className={cx(
        "docs-table",
        labels.length > 2 && "docs-table-stack",
        labels.join() === PROP_COLUMNS && "docs-table-props",
      )}
      label={`Table: ${labels.filter(Boolean).join(", ")}`}
    >
      <table role="table">
        {sections.map((section) =>
          cloneElement(
            section,
            { role: "rowgroup" },
            rowsOf(section).map((row) =>
              cloneElement(
                row,
                { role: "row" },
                elementsOf(row.props.children).map((cell, column) =>
                  cloneElement(
                    cell,
                    cell.type === "th"
                      ? { role: "columnheader", scope: "col" }
                      : {
                          // The first column names its row.
                          role:
                            column === 0 && textOf(cell.props.children).trim()
                              ? "rowheader"
                              : "cell",
                          "data-label": labels[column],
                        },
                  ),
                ),
              ),
            ),
          ),
        )}
      </table>
    </ScrollRegion>
  );
}
