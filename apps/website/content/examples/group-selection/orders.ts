import { createColumnHelper } from "@pretable/core";

export interface Order {
  id: string;
  order: string;
  region: string;
  city: string;
  status: "Pending" | "Fulfilled";
  amount: number;
}

function order(
  id: string,
  name: string,
  region: string,
  city: string,
  status: Order["status"],
  amount: number,
): Order {
  return { id, order: `${id} ${name}`, region, city, status, amount };
}

export const orders = [
  order("0001", "Juniper", "West", "Seattle", "Pending", 420),
  order("0002", "Cascade", "West", "Seattle", "Pending", 860),
  order("0003", "Meridian", "West", "Seattle", "Pending", 1250),
  order("0004", "Pine", "West", "Seattle", "Pending", 360),
  order("0005", "Harbor", "West", "Seattle", "Fulfilled", 580),
  order("0006", "Maple", "West", "Seattle", "Fulfilled", 220),
  order("0007", "Fieldwork", "West", "Portland", "Pending", 190),
  order("0008", "Reed", "West", "Portland", "Pending", 440),
  order("0009", "Bridge", "West", "Portland", "Pending", 650),
  order("0010", "Oak", "West", "Portland", "Pending", 720),
  order("0011", "Clay", "West", "Portland", "Fulfilled", 350),
  order("0012", "Horizon", "West", "Oakland", "Pending", 510),
  order("0013", "Lake", "West", "Oakland", "Pending", 820),
  order("0014", "Redwood", "West", "Oakland", "Pending", 490),
  order("0015", "Cedar", "West", "Oakland", "Pending", 620),
  order("0016", "Park", "West", "Oakland", "Fulfilled", 920),
  order("0017", "Alder", "East", "Boston", "Pending", 240),
  order("0018", "Beacon", "East", "Boston", "Pending", 680),
  order("0019", "Atlas", "East", "Boston", "Pending", 530),
  order("0020", "Cove", "East", "Boston", "Fulfilled", 180),
  order("0021", "Stone", "East", "Brooklyn", "Pending", 470),
  order("0022", "Union", "East", "Brooklyn", "Pending", 780),
  order("0023", "Linden", "East", "Brooklyn", "Fulfilled", 390),
];

export const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

const money = ({ value }: { value: unknown }) =>
  typeof value === "number" ? usd.format(value) : "—";

export const csvColumns = [
  { id: "order", header: "Order", type: "text" },
  { id: "status", header: "Status", type: "text" },
  {
    id: "amount",
    header: "Amount",
    type: "number",
    aggregate: "sum",
    format: money,
    formatAggregate: money,
  },
] as const;

const [orderField, statusField, amountField] = csvColumns;
const column = createColumnHelper<Order>();
const layout = {
  filterable: false,
  sortable: false,
  reorderable: false,
  resizable: false,
};

export const columns = [
  column.accessor("region", { ...layout, header: "Region", type: "text" }),
  column.accessor("city", { ...layout, header: "City", type: "text" }),
  column.accessor(orderField.id, {
    ...layout,
    ...orderField,
    flex: 1.4,
    minWidthPx: 134,
  }),
  column.accessor(statusField.id, {
    ...layout,
    ...statusField,
    flex: 1,
    minWidthPx: 104,
  }),
  column.accessor(amountField.id, {
    ...layout,
    ...amountField,
    flex: 1,
    minWidthPx: 94,
  }),
] as const;
