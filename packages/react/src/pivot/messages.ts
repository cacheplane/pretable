import {
  isValidDateValue,
  type FilterOperator,
  type PretableMultiPivotConfig,
  type PretablePivotConfig,
  type PretablePivotScope,
  type PretablePivotMeasure,
  type PretablePivotFailure,
} from "@pretable/core";
import { OPERATOR_LABELS } from "../filter-menu/filter-operators";
import { isSurfaceFilterGroup, type SurfaceFilterNode } from "../filter-tree";

/** Opt into the local report. Keep the scope store stable across renders. @public */
export interface PretablePivotOptions {
  readonly scope: PretablePivotScope;
  /** Seeds the first report and applies semantic changes. Required and authoritative with external settings. */
  readonly config?:
    | (PretablePivotConfig & { readonly measures?: never })
    | (PretableMultiPivotConfig & { readonly measure?: never });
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
  countRecords?: string;
  total?: string;
  addMeasure?: string;
  moveUp?: (measure: string) => string;
  moveDown?: (measure: string) => string;
  removeMeasure?: (measure: string) => string;
  measureLimits?: string;
  duplicateMeasure?: string;
  projectedWidth?: (dataColumns: number, totals: number) => string;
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

// Quote text and each selection separately so punctuation is never a separator
// inside a literal. Numbers and booleans retain their native spelling.
function literal(value: unknown): string {
  return typeof value === "string" ? JSON.stringify(value) : String(value);
}

function dateOrLiteral(value: unknown): string {
  return isValidDateValue(value) ? value : literal(value);
}

function isFilterOperator(operator: string): operator is FilterOperator {
  return Object.hasOwn(OPERATOR_LABELS, operator);
}

const describeFilter: PretablePivotMessages["filter"] = (
  label,
  operator,
  value,
) => {
  const phrase = isFilterOperator(operator)
    ? OPERATOR_LABELS[operator]
    : operator;
  if (
    value === undefined ||
    operator === "isEmpty" ||
    operator === "isNotEmpty"
  )
    return `${label} ${phrase}`;
  switch (operator) {
    case "gt":
    case "lt":
      return `${label} is ${phrase} ${literal(value)}`;
    case "gte":
    case "lte":
      return `${label} is ${phrase} to ${literal(value)}`;
    case "on":
    case "before":
    case "after":
      return `${label} is ${phrase} ${dateOrLiteral(value)}`;
    case "between":
    case "dateBetween":
      if (Array.isArray(value))
        return `${label} ${phrase} ${value.map(dateOrLiteral).join(" and ")} inclusive`;
      break;
    case "isAnyOf":
    case "isNoneOf":
      if (Array.isArray(value))
        return value.length
          ? `${label} ${phrase} ${value.map(literal).join(", ")}`
          : `${label} has no restriction`;
      break;
  }
  return `${label} ${phrase} ${literal(value)}`;
};

export const defaults: Required<PretablePivotMessages> = {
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
  countRecords: "Count records",
  total: "Total",
  addMeasure: "Add measure",
  moveUp: (measure) => "Move up " + measure,
  moveDown: (measure) => "Move down " + measure,
  removeMeasure: (measure) => "Remove " + measure,
  measureLimits: "Choose 1 to 4 measures.",
  duplicateMeasure:
    "Choose a different measure. Each combination must be unique.",
  projectedWidth: (data, totals) =>
    data +
    (data === 1 ? " data column" : " data columns") +
    " + " +
    totals +
    (totals === 1 ? " total" : " totals") +
    (data > 100 ? ". The data column limit is 100." : ""),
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
  filter: describeFilter,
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
    if (!isSurfaceFilterGroup(node))
      return m.filter(label(node.columnId), node.operator, node.value);
    if (!node.children.length) return m.unfiltered;
    return "(" + node.children.map(describe).join(" " + m[node.op] + " ") + ")";
  }
  return filters.length
    ? filters.map(describe).join(" " + m.and + " ")
    : m.unfiltered;
}
