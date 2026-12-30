// apps/website/app/components/heroGrid/roster.ts
import { COMMENTARY } from "./commentary";
import type { PositionRow } from "./types";

export interface RosterEntry {
  symbol: string;
  name: string;
  sector: string;
  /** Starting share count. */
  qty: number;
  /** Starting price (USD). */
  price: number;
  /** Change since the previous close when the demo opens, in percent. */
  dayPct: number;
  /** Per-name volatility multiplier for tick generation (0.5 calm – 1.6 hot). */
  vol: number;
}

/**
 * Illustrative, synthetic portfolio. Real tickers (public facts) with invented
 * holdings and prices. Ordered so the default weight-desc sort reads naturally.
 */
export const ROSTER: RosterEntry[] = [
  {
    symbol: "NVDA",
    name: "NVIDIA Corp",
    sector: "Technology",
    qty: 12500,
    price: 870.0,
    dayPct: 2.1,
    vol: 1.6,
  },
  {
    symbol: "MSFT",
    name: "Microsoft Corp",
    sector: "Technology",
    qty: 15300,
    price: 418.0,
    dayPct: 0.9,
    vol: 0.9,
  },
  {
    symbol: "AAPL",
    name: "Apple Inc",
    sector: "Technology",
    qty: 24000,
    price: 226.0,
    dayPct: 0.2,
    vol: 0.9,
  },
  {
    symbol: "AMZN",
    name: "Amazon.com Inc",
    sector: "Consumer",
    qty: 18000,
    price: 184.0,
    dayPct: 1.2,
    vol: 1.1,
  },
  {
    symbol: "GOOGL",
    name: "Alphabet Inc",
    sector: "Technology",
    qty: 16000,
    price: 178.0,
    dayPct: 0.6,
    vol: 1.0,
  },
  {
    symbol: "META",
    name: "Meta Platforms",
    sector: "Technology",
    qty: 9000,
    price: 512.0,
    dayPct: -2.6,
    vol: 1.2,
  },
  {
    symbol: "JPM",
    name: "JPMorgan Chase",
    sector: "Financials",
    qty: 14000,
    price: 214.0,
    dayPct: 0.4,
    vol: 0.8,
  },
  {
    symbol: "XOM",
    name: "Exxon Mobil",
    sector: "Energy",
    qty: 22000,
    price: 112.0,
    dayPct: 0.8,
    vol: 1.0,
  },
  {
    symbol: "UNH",
    name: "UnitedHealth Group",
    sector: "Health Care",
    qty: 5200,
    price: 498.0,
    dayPct: -3.4,
    vol: 0.9,
  },
  {
    symbol: "PFE",
    name: "Pfizer Inc",
    sector: "Health Care",
    qty: 40000,
    price: 28.5,
    dayPct: -4.2,
    vol: 1.1,
  },
  {
    symbol: "TSLA",
    name: "Tesla Inc",
    sector: "Consumer",
    qty: 8200,
    price: 240.0,
    dayPct: -1.9,
    vol: 1.6,
  },
  {
    symbol: "V",
    name: "Visa Inc",
    sector: "Financials",
    qty: 11000,
    price: 276.0,
    dayPct: 0.3,
    vol: 0.7,
  },
  {
    symbol: "AVGO",
    name: "Broadcom Inc",
    sector: "Technology",
    qty: 4200,
    price: 1380.0,
    dayPct: 1.7,
    vol: 1.3,
  },
  {
    symbol: "COST",
    name: "Costco Wholesale",
    sector: "Consumer",
    qty: 3400,
    price: 880.0,
    dayPct: -0.5,
    vol: 0.7,
  },
  {
    symbol: "HD",
    name: "Home Depot",
    sector: "Consumer",
    qty: 6000,
    price: 360.0,
    dayPct: -0.7,
    vol: 0.8,
  },
  {
    symbol: "CVX",
    name: "Chevron Corp",
    sector: "Energy",
    qty: 12000,
    price: 158.0,
    dayPct: 0.5,
    vol: 0.9,
  },
  {
    symbol: "ABBV",
    name: "AbbVie Inc",
    sector: "Health Care",
    qty: 9500,
    price: 178.0,
    dayPct: 0.3,
    vol: 0.8,
  },
  {
    symbol: "BAC",
    name: "Bank of America",
    sector: "Financials",
    qty: 30000,
    price: 39.0,
    dayPct: 0.6,
    vol: 0.9,
  },
  {
    symbol: "KO",
    name: "Coca-Cola Co",
    sector: "Consumer",
    qty: 26000,
    price: 62.0,
    dayPct: -0.2,
    vol: 0.5,
  },
  {
    symbol: "WMT",
    name: "Walmart Inc",
    sector: "Consumer",
    qty: 17000,
    price: 68.0,
    dayPct: 0.4,
    vol: 0.6,
  },
];

/** The price each name closed at yesterday. Day P&L is measured from it. */
export function previousClose({ price, dayPct }: RosterEntry): number {
  return price / (1 + dayPct / 100);
}

/**
 * The book the demo opens on: every position priced, with some analyst notes
 * already written. The rest arrive from the recording.
 */
export function startingPositions(): PositionRow[] {
  const base = ROSTER.map((entry) => ({
    ...entry,
    mkt: entry.qty * entry.price,
  }));
  const nav = base.reduce((sum, { mkt }) => sum + mkt, 0);
  return base.map((entry) => {
    const note = COMMENTARY.find(
      ({ symbol, opening }) => opening && symbol === entry.symbol,
    );
    return {
      id: entry.symbol,
      symbol: entry.symbol,
      name: entry.name,
      sector: entry.sector,
      qty: entry.qty,
      last: entry.price,
      mktValue: entry.mkt,
      dayPnl: Math.round((entry.price - previousClose(entry)) * entry.qty),
      dayPnlPct: entry.dayPct,
      weight: Number(((entry.mkt / nav) * 100).toFixed(1)),
      analyst: note?.chunks.join("") ?? "",
      flag: note?.flag ?? "hold",
    };
  });
}
