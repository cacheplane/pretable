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

/** What names a row when the table lists the parts of an API. */
const NAME_COLUMNS = new Set([
  "Prop",
  "Field",
  "Option",
  "Config option",
  "Member",
  "Type",
  "Area",
]);

/** Short facts about the named thing, set under its name. */
const META_COLUMNS = new Set(["Default", "Required", "Native ref"]);

/**
 * The place of each column in a reference table, or `null` when the table is
 * not one. A reference table names a prop, field or member in its first column
 * and has at most one column of each other kind.
 */
export function referenceParts(labels: readonly string[]): string[] | null {
  if (!NAME_COLUMNS.has(labels[0] ?? "") || labels.length < 2) return null;
  const parts = labels.map((label, column) =>
    column === 0
      ? "name"
      : label === "Type"
        ? "type"
        : META_COLUMNS.has(label)
          ? "meta"
          : "description",
  );
  return new Set(parts).size === parts.length ? parts : null;
}

/**
 * A Markdown table in a scroll region.
 *
 * On a phone, a table of three or more columns stacks: each row becomes a block
 * and each value sits beside its column's heading, which every body cell
 * carries as `data-label`. See `.docs-table-stack` in docs-content.css. A
 * reference table, whose types are too long for a column, looks the same on
 * every page: the name beside its type and description. See
 * `.docs-table-reference`. Its headings are hidden unless it has only two. Both set `display` on table elements, and browsers
 * drop table semantics when that happens, so the roles are written out.
 */
export function Table({ children }: { children?: ReactNode }) {
  const sections = elementsOf(children);
  const head = sections.find(({ type }) => type === "thead");
  const labels = rowsOf(head)
    .flatMap((row) => elementsOf(row.props.children))
    .map((cell) => textOf(cell.props.children).trim());
  const parts = referenceParts(labels);
  // With only a name and one other column, nothing else says what the second
  // one holds, so its heading stays in view.
  const headed = parts && labels.length === 2;

  return (
    <ScrollRegion
      className={cx(
        "docs-table",
        (labels.length > 2 || headed) && "docs-table-stack",
        parts && "docs-table-reference",
        headed && "docs-table-headed",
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
                          "data-part": parts?.[column],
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
