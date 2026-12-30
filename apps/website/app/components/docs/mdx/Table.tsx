import {
  Children,
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";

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

/**
 * A Markdown table in a scroll region.
 *
 * Every body cell carries its column's heading as `data-label`, which is what
 * API reference pages print beside the value when a phone stacks the row (see
 * `[data-api-reference]` in docs-content.css). Stacking sets `display` on table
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
      className="docs-table"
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
                      : { role: "cell", "data-label": labels[column] },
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
