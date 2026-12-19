import type {
  PretablePivotConfig,
  PretablePivotScope,
  PretablePivotMeasure,
  PretablePivotFailure,
} from "@pretable/core";
import { isSurfaceFilterGroup, type SurfaceFilterNode } from "../filter-tree";

/** Opt into the local report. Keep the scope store stable across renders. @public */
export interface PretablePivotOptions {
  readonly scope: PretablePivotScope;
  /** Applied on entry and on semantic changes. Required with external settings only. */
  readonly config?: PretablePivotConfig;
  readonly messages?: Partial<PretablePivotMessages>;
}

/** Labels, announcements and formatting for the report and its controls. @public */
export interface PretablePivotMessages {
  table: string;
  pivot: string;
  settings: string;
  pending: string;
  layout: string;
  swap: string;
  rows: string;
  columns: string;
  values: string;
  measure: string;
  field: string;
  choose: string;
  count: string;
  avg: string;
  sum: string;
  min: string;
  max: string;
  cancel: string;
  apply: string;
  different: string;
  setup: string;
  preparing: string;
  empty: string;
  filters: string;
  unfiltered: string;
  and: string;
  or: string;
  noMatch: string;
  noNumbers: string;
  indeterminate: string;
  stale: string;
  vanished: string;
  reopen: string;
  close: string;
  next: string;
  previous: string;
  details: string;
  contribution: string;
  included: string;
  missing: string;
  nan: string;
  nonNumeric: string;
  blank: string;
  grand: string;
  all: (field: string) => string;
  axes: (rows: string, columns: string) => string;
  quantity: (measure: string, field: string) => string;
  counts: (matches: number, contributors: number) => string;
  typed: (label: string, type: string) => string;
  filter: (label: string, operator: string, value: unknown) => string;
  failure: (reason: PretablePivotFailure["reason"]) => string;
}

export const defaults: PretablePivotMessages = {
  table: "Table",
  pivot: "Pivot",
  settings: "Pivot settings",
  pending: "Unapplied changes",
  layout: "Layout",
  swap: "Swap",
  rows: "Rows",
  columns: "Columns",
  values: "Values",
  measure: "Measure",
  field: "Field",
  choose: "Choose field",
  count: "Count rows",
  avg: "Average",
  sum: "Sum",
  min: "Minimum",
  max: "Maximum",
  cancel: "Cancel",
  apply: "Apply",
  different: "Choose different fields for rows and columns.",
  setup: "Choose rows, columns and a measure in Pivot settings.",
  preparing: "Preparing report…",
  empty: "No matching records. Change the source filters.",
  filters: "Source filters",
  unfiltered: "All records",
  and: "and",
  or: "or",
  noMatch: "No matching records",
  noNumbers: "No numeric values",
  indeterminate: "Indeterminate",
  stale: "Source data changed. These records are out of date.",
  vanished: "The selected cell is no longer in the report.",
  reopen: "Reopen",
  close: "Close",
  next: "Next",
  previous: "Previous",
  details: "Matching records",
  contribution: "Contribution",
  included: "Included",
  missing: "Missing value",
  nan: "Not a number",
  nonNumeric: "Non-numeric value",
  blank: "Blank",
  grand: "Grand total",
  all: (field) =>
    "All " + field.toLowerCase() + (field.endsWith("s") ? "" : "s"),
  axes: (rows, columns) => rows + " by " + columns,
  quantity: (measure, field) => measure + " " + field,
  counts: (matches, contributors) =>
    matches +
    (matches === 1 ? " match" : " matches") +
    ", " +
    contributors +
    (contributors === 1 ? " contributor" : " contributors"),
  typed: (label, type) => label + " (" + type + ")",
  filter: (label, operator, value) =>
    [label, operator, value].filter((part) => part !== undefined).join(" "),
  failure: (reason) => {
    switch (reason) {
      case "columns":
        return "Too many columns. Narrow the filter or choose a column with fewer values.";
      case "memory":
      case "pairs":
        return "Report too large. Narrow the filter or choose fields with fewer values.";
      case "unsupported-value":
        return "Unsupported value. Choose scalar fields.";
      case "invalid-config":
        return "Check the selected fields and measure.";
      case "unavailable":
        return "Access unavailable. Check the source and permissions.";
      case "cancelled":
        return "Preparation cancelled. Try again.";
      default:
        return "Could not read the source. Check the fields and try again.";
    }
  },
};

export type Field = { id: string; label: string; numeric: boolean };
export function measureLabel(
  m: PretablePivotMessages,
  label: (id: string) => string,
  measure: PretablePivotMeasure,
) {
  return measure.kind === "count"
    ? m.count
    : m.quantity(m[measure.kind], label(measure.field));
}
export function filterLabel(
  m: PretablePivotMessages,
  label: (id: string) => string,
  filters: readonly SurfaceFilterNode[],
) {
  function describe(node: SurfaceFilterNode): string {
    return isSurfaceFilterGroup(node)
      ? "(" + node.children.map(describe).join(" " + m[node.op] + " ") + ")"
      : m.filter(label(node.columnId), node.operator, node.value);
  }
  return filters.length
    ? filters.map(describe).join(" " + m.and + " ")
    : m.unfiltered;
}
