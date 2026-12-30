import { useMemo } from "react";

import { cx } from "../ui/cx";
import { fmtCompactUsd, fmtPct, fmtSignedUsd } from "./format";
import type { PasteSummary } from "./qty-paste";
import type { SelectionSummary } from "./selection";
import { SelectionSection } from "./sidebar/SelectionSection";
import type { PositionRow } from "./types";

export interface PortfolioSummaryProps {
  rows: readonly PositionRow[];
  selection: SelectionSummary | null;
  copied: boolean;
  paste?: PasteSummary | null;
}

/** A neutral ramp, so the bar never competes with the grid's own colours. */
const SECTOR_FILL: Record<string, string> = {
  Technology: "var(--pt-ink)",
  "Health Care": "var(--pt-text-secondary)",
  Consumer: "var(--pt-text-muted)",
  Financials: "var(--pt-rule-strong)",
  Energy: "var(--pt-surface-hover)",
};
const OTHER_FILL = "var(--pt-rule-strong)";
const MAX_ALERTS = 2;
/** The largest ones fit beside the figures at every width. The bar has all. */
const MAX_SECTORS = 3;

function buildModel(rows: readonly PositionRow[]) {
  const nav = rows.reduce((s, r) => s + r.mktValue, 0);
  const dayPnl = rows.reduce((s, r) => s + r.dayPnl, 0);
  const prevNav = nav - dayPnl;
  const dayPnlPct = prevNav > 0 ? (dayPnl / prevNav) * 100 : 0;

  const bySector = new Map<string, number>();
  for (const r of rows)
    bySector.set(r.sector, (bySector.get(r.sector) ?? 0) + r.mktValue);
  const sectors = [...bySector.entries()]
    .map(([name, mkt]) => ({
      name,
      pct: nav > 0 ? (mkt / nav) * 100 : 0,
      fill: SECTOR_FILL[name] ?? OTHER_FILL,
    }))
    .sort((a, b) => b.pct - a.pct);

  const alerts = rows.filter(
    (r) => (r.flag === "risk" || r.flag === "watch") && r.analyst.length > 0,
  );

  return { nav, dayPnl, dayPnlPct, sectors, alerts };
}

/**
 * The book in one line under the grid. The figures change all the time and keep
 * one height at each width. Larger text spacing can still make it grow.
 */
export function PortfolioSummary({
  rows,
  selection,
  copied,
  paste = null,
}: PortfolioSummaryProps) {
  const model = useMemo(() => buildModel(rows), [rows]);

  return (
    <aside
      aria-label="Portfolio summary"
      className="grid min-h-[68px] grid-cols-2 gap-x-6 px-4 pt-4 text-caption md:min-h-[84px] md:grid-cols-[auto_auto_1fr] md:gap-x-8 lg:grid-cols-[auto_auto_3fr_2fr] lg:gap-x-10"
    >
      <div className="md:min-w-24">
        <p className="text-muted">Net asset value</p>
        <p
          className="text-body font-semibold tabular-nums"
          data-testid="summary-nav"
        >
          {fmtCompactUsd(model.nav)}
        </p>
      </div>

      <div className="md:min-w-40">
        <p className="text-muted">Day P&amp;L</p>
        <p
          className={cx(
            "text-body font-semibold tabular-nums",
            model.dayPnl >= 0 ? "text-ok" : "text-danger",
          )}
          data-testid="summary-pnl"
        >
          {fmtSignedUsd(model.dayPnl)}{" "}
          {/* Always its own line where the two never fit on one, so a
              changing figure cannot move the page. */}
          <span className="text-caption max-[374px]:block">
            {fmtPct(model.dayPnlPct)}
          </span>
        </p>
      </div>

      <div className="hidden min-w-0 lg:block">
        <p className="text-muted">Allocation</p>
        <div className="mt-1.5 flex h-2 gap-0.5 overflow-hidden rounded-pill">
          {model.sectors.map(({ name, pct, fill }) => (
            <span key={name} style={{ width: `${pct}%`, background: fill }} />
          ))}
        </div>
        <p className="mt-1.5 truncate text-muted">
          {model.sectors
            .slice(0, MAX_SECTORS)
            .map(({ name, pct }) => `${name} ${pct.toFixed(0)}%`)
            .join(", ")}
        </p>
      </div>

      <div className="hidden min-w-0 md:block">
        {selection || paste ? (
          <SelectionSection copied={copied} paste={paste} summary={selection} />
        ) : (
          <>
            <p className="text-muted">Analyst alerts</p>
            {model.alerts.slice(0, MAX_ALERTS).map(({ id, symbol, flag }) => (
              <p className="truncate" data-testid="summary-alert" key={id}>
                <strong className="font-semibold">{symbol}</strong>{" "}
                {flag === "risk" ? "flagged for review" : "on watch"}
              </p>
            ))}
            {model.alerts.length === 0 ? <p>None yet</p> : null}
          </>
        )}
      </div>
    </aside>
  );
}
