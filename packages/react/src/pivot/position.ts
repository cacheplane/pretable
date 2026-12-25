import type { PivotReport } from "./runtime";

export interface Target {
  r: number;
  c: number;
  row: string | null;
  column: string | null;
  measureKey?: string | undefined;
  address: string;
}

// The row and column totals follow their respective axis members. Resolve
// only the active coordinate, keeping large structural addresses out of the DOM.
export function targetAt(
  report: PivotReport,
  r: number,
  c: number,
): Target | null {
  const measures = "measures" in report ? report.measures : undefined;
  const span = measures?.length ?? 1;
  const { rows, columns } = report;
  if (r < 0 || r > rows.length || c < 0 || c >= (columns.length + 1) * span)
    return null;
  const row = rows[r]?.key ?? null;
  const column = columns[Math.floor(c / span)]?.key ?? null;
  const measureKey = measures?.[c % span]?.key;
  const cell =
    "measures" in report
      ? report.lookup(row, column, measureKey!)
      : report.lookup(row, column);
  return cell ? { r, c, row, column, measureKey, address: cell.address } : null;
}

// A host may switch between single and grouped reports while a dialog is
// open. The structural address remains comparable across the two APIs.
export function resolveTarget(
  report: PivotReport,
  { row, column, measureKey, address }: Target,
) {
  if ("measures" in report) {
    for (const [offset, { key }] of report.measures.entries()) {
      if (measureKey !== undefined && key !== measureKey) continue;
      const cell = report.lookup(row, column, key);
      if (cell?.address === address) return { cell, offset, measureKey: key };
    }
  } else {
    const cell = report.lookup(row, column);
    if (cell?.address === address)
      return { cell, offset: 0, measureKey: undefined };
  }
}

export function locate(report: PivotReport, target: Target) {
  const match = resolveTarget(report, target);
  const span = "measures" in report ? report.measures.length : 1;
  const row =
    target.row === null
      ? report.rows.length
      : report.rows[target.r]?.key === target.row
        ? target.r
        : report.rows.findIndex((axis) => axis.key === target.row);
  const group =
    target.column === null
      ? report.columns.length
      : report.columns.findIndex((axis) => axis.key === target.column);
  // Preserve either surviving dimension even if the complete address
  // disappeared. Prefer a neighbor in the same group over a different group.
  const r = row < 0 ? Math.min(target.r, report.rows.length - 1) : row;
  const c =
    group < 0
      ? Math.min(target.c, report.columns.length * span - 1)
      : group * span +
        (match?.offset ??
          Math.min(span - 1, Math.max(0, target.c - group * span)));
  return { pos: { r, c }, match };
}
