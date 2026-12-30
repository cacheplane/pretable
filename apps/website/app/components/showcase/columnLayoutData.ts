import type { PretableColumn } from "@pretable/react";

export interface LayoutRow extends Record<string, unknown> {
  id: string;
  symbol: string;
  name: string;
  sector: string;
  qty: number;
  last: number;
  mktValue: number;
  dayPnl: number;
  weight: number;
  note: string;
}

const mk = (
  symbol: string,
  name: string,
  sector: string,
  qty: number,
  last: number,
  dayPnl: number,
  weight: number,
  note: string,
): LayoutRow => ({
  id: symbol,
  symbol,
  name,
  sector,
  qty,
  last,
  mktValue: Math.round(qty * last),
  dayPnl,
  weight,
  note,
});

export const LAYOUT_ROWS: LayoutRow[] = [
  mk(
    "NVDA",
    "NVIDIA",
    "Technology",
    12000,
    121.4,
    18420,
    6.4,
    "Trim into strength",
  ),
  mk("MSFT", "Microsoft", "Technology", 8200, 432.1, -9100, 5.8, "Core hold"),
  mk("AAPL", "Apple", "Technology", 9400, 224.3, 4200, 5.1, "Hold"),
  mk("AMZN", "Amazon", "Consumer", 6100, 186.7, 7300, 4.4, "Add on dips"),
  mk("JPM", "JPMorgan", "Financials", 7300, 211.9, -2600, 4.1, "Watch rates"),
  mk("LLY", "Eli Lilly", "Health Care", 2100, 812.5, 15800, 3.9, "Hold"),
  mk("XOM", "Exxon Mobil", "Energy", 9800, 112.6, -3300, 3.2, "Trim"),
  mk("UNH", "UnitedHealth", "Health Care", 1900, 528.4, 2100, 3.0, "Hold"),
  mk("V", "Visa", "Financials", 4200, 289.1, 1500, 2.8, "Core hold"),
  mk("CVX", "Chevron", "Energy", 5600, 158.2, -1200, 2.3, "Watch"),
  mk("HD", "Home Depot", "Consumer", 2400, 392.7, 3600, 2.1, "Hold"),
  mk("PFE", "Pfizer", "Health Care", 14500, 28.4, -900, 1.1, "Under review"),
];

const SYMBOL_PX = 120;
const NOTE_PX = 176;
const SECTOR_PX = 160;
/** The least each needs for its longest word. */
const MIN_NAME_PX = 122;
const MIN_SECTOR_PX = 112;

/**
 * Widths for the two columns after the left pin, so that at rest a column edge
 * lands on the right pin and nothing is cut there. `between` is the room the
 * pins leave.
 */
export function restingWidths(between: number): {
  name: number;
  sector: number;
} {
  if (between < MIN_NAME_PX + MIN_SECTOR_PX) {
    // Name alone fills it, unless even that has to be cut.
    return { name: Math.max(between, MIN_NAME_PX), sector: SECTOR_PX };
  }
  const name = Math.max(MIN_NAME_PX, Math.round(between * 0.47));
  return { name, sector: between - name };
}

export function makeLayoutColumns({
  compact = false,
  viewportWidth,
}: {
  compact?: boolean;
  /** The grid's own width. Without it the middle columns keep fixed widths. */
  viewportWidth?: number;
} = {}): PretableColumn<LayoutRow>[] {
  const { name, sector } =
    viewportWidth === undefined
      ? { name: 210, sector: SECTOR_PX }
      : restingWidths(viewportWidth - SYMBOL_PX - (compact ? 0 : NOTE_PX));
  const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
  const signedUsd = (n: number) =>
    `${n < 0 ? "-" : "+"}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
  // Total width intentionally exceeds the showcase container so the
  // grid scrolls horizontally — that is what makes the pinned "Symbol" and
  // "Analyst note" columns visibly stick to the viewport's two edges. Both
  // edges are pinned on purpose: the left one carries header overlays (the
  // resize strip and the filter funnel) whose sticky geometry differs from the
  // right one's, and the smoke suite measures both.
  return [
    {
      id: "symbol",
      header: "Symbol",
      widthPx: SYMBOL_PX,
      pinned: "left",
      value: (r) => r.symbol,
    },
    { id: "name", header: "Name", widthPx: name, value: (r) => r.name },
    { id: "sector", header: "Sector", widthPx: sector, value: (r) => r.sector },
    {
      id: "qty",
      header: "Qty",
      type: "number",
      widthPx: 120,
      value: (r) => r.qty,
      format: ({ value }) => (value as number).toLocaleString("en-US"),
    },
    {
      id: "last",
      header: "Last",
      type: "number",
      widthPx: 120,
      value: (r) => r.last,
      format: ({ value }) => usd(value as number),
    },
    {
      id: "mktValue",
      header: "Mkt Value",
      type: "number",
      widthPx: 160,
      value: (r) => r.mktValue,
      format: ({ value }) => usd(value as number),
    },
    {
      id: "dayPnl",
      header: "Day P&L",
      type: "number",
      widthPx: 140,
      value: (r) => r.dayPnl,
      format: ({ value }) => signedUsd(value as number),
    },
    {
      id: "weight",
      header: "Weight",
      type: "number",
      widthPx: 120,
      value: (r) => r.weight,
      format: ({ value }) => `${(value as number).toFixed(1)}%`,
    },
    {
      id: "note",
      header: "Analyst note",
      widthPx: NOTE_PX,
      ...(compact ? {} : { pinned: "right" as const }),
      value: (r) => r.note,
    },
  ];
}
