import { createColumnHelper, numberFormats } from "@pretable/core";

export interface Order {
  id: string;
  status: string;
  locked?: boolean;
  date: string;
  region: string;
  amount: number | null;
}

export const orders: Order[] = [
  {
    id: "0001",
    status: "Pending",
    date: "2026-03-14",
    region: "West",
    amount: 100,
  },
  {
    id: "0002",
    status: "Pending",
    date: "2026-04-12",
    region: "West",
    amount: 20,
  },
  {
    id: "0003",
    status: "Pending",
    date: "2026-05-08",
    region: "West",
    amount: 20,
  },
  {
    id: "0004",
    status: "Pending",
    date: "2026-06-24",
    region: "West",
    amount: 20,
  },
  {
    id: "0005",
    status: "Pending",
    date: "2026-06-30",
    region: "West",
    amount: null,
  },
];

const money = numberFormats.money({
  currency: "USD",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
const usd = new Intl.NumberFormat("en-US", money);
const column = createColumnHelper<Order>();
const layout = {
  flex: 1,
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
    minWidthPx: 66,
    aggregate: "count",
    formatSummary: ({ value }) => String(value ?? "—"),
  }),
  {
    ...column.accessor("status", {
      ...layout,
      type: "enum",
      header: "Status",
      flex: 1.3,
      minWidthPx: 92,
      editable: ({ row }) => !row.locked,
    }),
    filterable: true,
    options: [{ value: "Pending" }, { value: "Ready" }],
  },
  column.accessor("date", {
    ...layout,
    type: "date",
    header: "Date",
    dateFormat: { dateStyle: "medium" },
    flex: 1.35,
    minWidthPx: 124,
  }),
  column.accessor("region", { ...layout, type: "text", header: "Region" }),
  column.accessor("amount", {
    ...layout,
    flex: 1.2,
    type: "number",
    header: "Amount",
    minWidthPx: 80,
    aggregate: "sum",
    numberFormat: money,
    formatSummary: ({ value }) => (value === null ? "—" : usd.format(value)),
  }),
] as const;
