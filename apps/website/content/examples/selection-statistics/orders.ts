import { createColumnHelper, numberFormats } from "@pretable/core";

interface Order {
  id: string;
  date: string;
  region: string;
  quarter: string;
  amount: number | null;
}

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
  {
    id: "0005",
    date: "2026-06-30",
    region: "West",
    quarter: "Q2",
    amount: null,
  },
];

export const withZero = orders.map((row) =>
  row.amount === null ? { ...row, amount: 0 } : row,
);
export const getRowId = (row: Order) => row.id;

const column = createColumnHelper<Order>();
const layout = {
  flex: 1,
  sortable: false,
  filterable: false,
  reorderable: false,
  resizable: false,
};

export const columns = [
  column.accessor("id", {
    ...layout,
    type: "text",
    header: "Order",
    aggregate: "count",
  }),
  column.accessor("date", {
    ...layout,
    type: "date",
    header: "Date",
    dateFormat: { dateStyle: "medium" },
    minWidthPx: 124,
  }),
  column.accessor("region", { ...layout, type: "text", header: "Region" }),
  column.accessor("quarter", { ...layout, type: "text", header: "Quarter" }),
  column.accessor("amount", {
    ...layout,
    type: "number",
    header: "Amount",
    aggregate: "sum",
    numberFormat: numberFormats.money({
      currency: "USD",
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }),
  }),
];

const medium = columns.filter(({ id }) => id !== "region");
const narrow = medium.filter(({ id }) => id !== "date");

export function columnsForWidth(width: number) {
  if (width < 430) return narrow;
  if (width < 560) return medium;
  return columns;
}
