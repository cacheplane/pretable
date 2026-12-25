import { createColumnHelper, numberFormats } from "@pretable/core";

export interface Order {
  id: string;
  region: string;
  quarter: string;
  amount: number | null;
  status: string;
}

const column = createColumnHelper<Order>();
function orderColumns(numberFormat?: Intl.NumberFormatOptions) {
  return [
    column.accessor("id", { type: "text", header: "Order", widthPx: 110 }),
    column.accessor("region", { type: "text", header: "Region", widthPx: 110 }),
    column.accessor("quarter", {
      type: "text",
      header: "Quarter",
      widthPx: 110,
    }),
    column.accessor("amount", {
      type: "number",
      header: "Amount",
      widthPx: 110,
      ...(numberFormat && { numberFormat }),
    }),
    column.accessor("status", { type: "text", header: "Status", widthPx: 130 }),
  ] as const;
}

export const columns = orderColumns();
export const currencyColumns = orderColumns(
  numberFormats.money({ currency: "USD", maximumFractionDigits: 0 }),
);

function order(
  id: number,
  region: string,
  quarter: string,
  amount: number | null,
  status = "Fulfilled",
): Order {
  return { id: "Order " + id, region, quarter, amount, status };
}

export const orders = [
  order(1, "West", "Q1", 10),
  order(2, "West", "Q2", 20),
  order(3, "West", "Q2", 30),
  order(4, "West", "Q2", 40),
  order(5, "East", "Q1", 0),
  order(6, "East", "Q2", 900, "Cancelled"),
];
export const comparison = [
  order(1, "West", "Q1", 100),
  order(2, "West", "Q2", 20),
  order(3, "West", "Q2", 20),
  order(4, "West", "Q2", 20),
];
const missing = order(7, "West", "Q2", null);
export const ordersWithMissing = [...orders, missing];
export const comparisonWithMissing = [...comparison, missing];
export const many = Array.from({ length: 201 }, (_, i) =>
  order(i + 1, "West", "Q2", i + 1),
);
