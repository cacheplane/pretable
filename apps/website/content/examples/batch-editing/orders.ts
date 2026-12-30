import { createColumnHelper, numberFormats } from "@pretable/core";

export interface Order {
  id: string;
  status: string;
  priority: string;
  amount: number | null;
}

export const orders: Order[] = [
  { id: "0001", status: "Pending", priority: "Normal", amount: 100 },
  { id: "0002", status: "Pending", priority: "Normal", amount: 20 },
  { id: "0003", status: "Pending", priority: "Low", amount: 20 },
  { id: "0004", status: "Pending", priority: "High", amount: 20 },
  { id: "0005", status: "Pending", priority: "Normal", amount: null },
];

const money = numberFormats.money({
  currency: "USD",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
const usd = new Intl.NumberFormat("en-US", money);
const column = createColumnHelper<Order>();
const layout = {
  sortable: false,
  reorderable: false,
  resizable: false,
  filterable: false,
};

export const columns = [
  column.accessor("id", {
    ...layout,
    type: "text",
    header: "Order",
    pinned: "left",
    widthPx: 76,
    aggregate: "count",
    formatSummary: ({ value }) => String(value ?? "—"),
  }),
  {
    ...column.accessor("status", {
      ...layout,
      type: "enum",
      header: "Status",
      flex: 1.2,
      minWidthPx: 104,
      editable: true,
    }),
    options: [{ value: "Pending" }, { value: "Ready" }],
  },
  {
    ...column.accessor("priority", {
      ...layout,
      type: "enum",
      header: "Priority",
      flex: 1,
      minWidthPx: 94,
      editable: true,
    }),
    options: [{ value: "Low" }, { value: "Normal" }, { value: "High" }],
  },
  column.accessor("amount", {
    ...layout,
    flex: 1,
    type: "number",
    header: "Amount",
    minWidthPx: 100,
    aggregate: "sum",
    numberFormat: money,
    formatSummary: ({ value }) => (value === null ? "—" : usd.format(value)),
    editable: true,
    validate: (value) =>
      value === null || value >= 0 || "Enter an amount of zero or more.",
  }),
] as const;
