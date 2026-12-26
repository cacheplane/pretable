import { createColumnHelper, numberFormats } from "@pretable/core";

export interface Order {
  id: string;
  date: string;
  region: string;
  quarter: string;
  amount: number | null;
}

const column = createColumnHelper<Order>();
export const columns = [
  column.accessor("id", { type: "text", header: "Order", widthPx: 96 }),
  column.accessor("date", {
    type: "date",
    header: "Date",
    flex: 1,
    minWidthPx: 132,
  }),
  column.accessor("region", {
    type: "text",
    header: "Region",
    flex: 1,
    minWidthPx: 110,
  }),
  column.accessor("quarter", {
    type: "text",
    header: "Quarter",
    flex: 1,
    minWidthPx: 110,
  }),
  column.accessor("amount", {
    type: "number",
    header: "Amount",
    flex: 1,
    minWidthPx: 110,
    numberFormat: numberFormats.money({
      currency: "USD",
      maximumFractionDigits: 0,
    }),
  }),
] as const;

export const orders: Order[] = [
  {
    id: "0001",
    date: "2026-03-14",
    region: "West",
    quarter: "Q1",
    amount: 100,
  },
  { id: "0002", date: "2026-04-12", region: "West", quarter: "Q2", amount: 20 },
  { id: "0003", date: "2026-05-08", region: "West", quarter: "Q2", amount: 20 },
  { id: "0004", date: "2026-06-24", region: "West", quarter: "Q2", amount: 20 },
];

export const withMissing = [
  ...orders,
  {
    id: "0005",
    date: "2026-06-30",
    region: "West",
    quarter: "Q2",
    amount: null,
  },
];
