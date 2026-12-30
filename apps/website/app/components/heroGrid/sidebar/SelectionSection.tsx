import type { PasteSummary } from "../qty-paste";
import type { SelectionSummary } from "../selection";

const plural = (n: number, noun: string): string =>
  `${n} ${noun}${n === 1 ? "" : "s"}`;

export interface SelectionSectionProps {
  summary: SelectionSummary | null;
  copied: boolean;
  paste?: PasteSummary | null;
}

export function SelectionSection({
  summary,
  copied,
  paste = null,
}: SelectionSectionProps) {
  if (!summary && !paste) return null;
  return (
    <section aria-label="Selection">
      <p className="text-muted">Selection</p>
      {/* Two lines fit here, and a paste can take both. */}
      {summary && !paste && (
        <p className="font-semibold">
          {summary.rows} × {summary.cols} selected · ⌘C to copy
          {copied && <span className="text-ok"> · Copied</span>}
        </p>
      )}
      {paste && (
        <p className="font-semibold" data-testid="paste-summary">
          Pasted {paste.applied} of {paste.total}
          {paste.rejected > 0 && ` · ${paste.rejected} rejected`}
          {paste.clippedRows > 0 &&
            ` · ${plural(paste.clippedRows, "row")} past the end`}
          {paste.clippedColumns > 0 &&
            ` · ${plural(paste.clippedColumns, "column")} past the last column`}
        </p>
      )}
    </section>
  );
}
