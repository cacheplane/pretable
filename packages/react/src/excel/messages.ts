import type { ExcelNotices, ExcelReason } from "./types";

const failures: Record<ExcelReason, string> = {
  denied: "Export is no longer available.",
  unavailable:
    "Excel export needs a complete local report and an available worker.",
  busy: "Finish pending changes before exporting.",
  collapsed: "Expand all groups in the table and try again.",
  "group-scope": "Group totals must use matching rows.",
  "too-large": "Reduce rows, columns or measures before exporting.",
  value: "A value cannot be represented safely.",
  "unsafe-number":
    "An integer is unsafe. Supply it as text or bigint before exporting.",
  filename:
    "Use a valid file name of 1 to 80 characters, without path separators or reserved names.",
  "sheet-name": "Choose a valid worksheet name before exporting.",
  stale: "Review the latest report before exporting.",
  worker: "Workbook preparation failed.",
  delivery: "Workbook download failed.",
};

const conversions: Record<keyof ExcelNotices, string> = {
  rounded: "rounded to 15 significant digits",
  longInteger: "stored as text to preserve integer digits",
  earlyDate: "stored as ISO text for dates before 1900",
  magnitude: "stored as text outside Excel’s numeric range",
  nonFinite: "stored as text for non-finite values",
  format: "shown with a neutral format",
};

const units = {
  row: "row",
  column: "column",
  measure: "measure",
  record: "record",
  total: "total",
};

export const english = {
  title: "Export to Excel",
  table: "Table · All matching rows",
  filtered: "Filtered table · All matching rows",
  pivot: "Applied pivot · Values only",
  draft: "Unapplied settings excluded",
  preview: "Worksheet preview",
  empty: "No matching rows",
  worksheet: "1 worksheet",
  filename: "File name",
  prepare: "Prepare workbook",
  close: "Close",
  cancel: "Cancel",
  retry: "Review again",
  backToTable: "Return to table",
  backToReport: "Return to report",
  download: "Download",
  downloadRequested: "Download requested",
  delivering: "Requesting download",
  checking: "Checking report",
  writing: "Writing rows",
  finishing: "Finishing workbook",
  ready: "Ready",
  allInput:
    "Includes an all-input total. Rows outside the filter contribute to that total only.",
  tableNote: "All matching records are included, regardless of selection.",
  pivotNote:
    "Totals use the underlying records. Detail records stay out of the workbook.",
  failure: (reason: ExcelReason) => failures[reason],
  quantity: (kind: keyof typeof units, count: number, formatted: string) =>
    formatted + " " + units[kind] + (count === 1 ? "" : "s"),
  omitted: (counts: string) => "Sample · " + counts + " omitted from preview",
  conversion: (kind: keyof ExcelNotices, count: number, formatted: string) =>
    formatted + (count === 1 ? " cell " : " cells ") + conversions[kind] + ".",
};

/** Dialog labels and announcements. The locale of the surface formats counts. @public */
export type ExcelMessages = typeof english;
