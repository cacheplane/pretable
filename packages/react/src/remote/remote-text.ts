import type { PretableColumn } from "../types";
import { defaultCoerceForCopy } from "../copy";
import {
  formatDataCellValue,
  type compileValueFormatters,
} from "../value-formatting";
export type ReadColumn<Row extends object> = PretableColumn<Row> & {
  accessor?: (row: Row) => unknown;
};
export function remoteText<Row extends object>(
  row: Row,
  column: ReadColumn<Row>,
  valueFormatters: ReturnType<typeof compileValueFormatters>,
) {
  return remoteCell(row, column, valueFormatters).text;
}

export function remoteCell<Row extends object>(
  row: Row,
  column: ReadColumn<Row>,
  valueFormatters: ReturnType<typeof compileValueFormatters>,
) {
  const accessor = column.accessor ?? column.value;
  const value = accessor ? accessor(row) : Reflect.get(row, column.id);
  const text = formatDataCellValue({
    row,
    value,
    column,
    valueFormatters,
    fallback: defaultCoerceForCopy,
  });
  // A custom formatter can turn even a numeric value into a formula.
  return { text, raw: column.format === undefined ? value : undefined };
}

import type { PretableRemoteGroup } from "@pretable/core";
import { formatAggregateValue } from "../value-formatting";

export function groupText<Row extends object>(
  node: PretableRemoteGroup,
  expanded: boolean,
  column: ReadColumn<Row>,
  id: string,
  valueFormatters: ReturnType<typeof compileValueFormatters>,
) {
  const entry = node.aggregates[id];
  if (!entry) return "";
  if (entry.state !== "ready")
    return entry.state === "error" ? "Error" : "Unavailable";
  const segment = node.route[node.route.length - 1]!;
  const text = formatAggregateValue({
    column,
    group: {
      id: node.id,
      groupId: node.id,
      columnId: segment.columnId,
      value: segment.key,
      depth: node.route.length - 1,
      childCount: node.childCount,
      expanded,
      aggregates: { [column.id]: entry.value },
    },
    valueFormatters,
    scope: "all",
    fallback: defaultCoerceForCopy,
  });
  return entry.completeness === "partial" ? text + " (partial)" : text;
}
