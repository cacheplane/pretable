import {
  createColumnHelper,
  createLocalRowModel,
  type PretableQueryFor,
} from "@pretable/core";

function order(
  id: string,
  name: string,
  city: string,
  amount: number,
  onHold = false,
) {
  return {
    id,
    name,
    order: id + " " + name,
    city,
    region: "West",
    amount,
    onHold,
  };
}

export type Order = ReturnType<typeof order>;
const rows = [
  order("0001", "Juniper", "Seattle", 420),
  order("0002", "Cascade", "Seattle", 860, true),
  order("0003", "Meridian", "Seattle", 1250),
  order("0004", "Pine", "Seattle", 360),
  order("0007", "Fieldwork", "Portland", 190),
  order("0008", "Reed", "Portland", 440, true),
  order("0009", "Bridge", "Portland", 650),
  order("0010", "Oak", "Portland", 720),
  order("0012", "Horizon", "Oakland", 510),
  order("0013", "Lake", "Oakland", 820),
  order("0014", "Redwood", "Oakland", 490),
  order("0015", "Cedar", "Oakland", 620),
];

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
const money = ({ value }: { value: unknown }) =>
  typeof value === "number" ? usd.format(value) : "—";

export const csvColumns = [
  { id: "order", header: "Order", type: "text" },
  {
    id: "amount",
    header: "Amount",
    type: "number",
    aggregate: "sum",
    format: money,
    formatAggregate: money,
  },
] as const;
const [orderField, amountField] = csvColumns;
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
  column.accessor(orderField.id, { ...layout, ...orderField }),
  column.accessor("onHold", { ...layout, header: "On hold", type: "boolean" }),
  column.accessor(amountField.id, {
    ...layout,
    ...amountField,
    formatSummary: money,
    flex: 1,
    minWidthPx: 66,
  }),
] as const;

export function query(held: boolean): PretableQueryFor<typeof columns> {
  return {
    filters: held
      ? [{ columnId: "onHold", operator: "isAnyOf", value: [true] }]
      : [],
    rowGroups: [
      { columnId: "region", direction: "desc" },
      { columnId: "city", direction: "desc" },
    ],
    sort: [],
  };
}

export function createOrders() {
  const model = createLocalRowModel({
    rows,
    columns,
    query: query(false),
    initialExpansion: { kind: "collapsed" },
  });
  // Reveal Cascade and its reason without opening the other cities.
  const { snapshot } = model.getState();
  let parent = snapshot.parentGroupOf({ kind: "data", rowId: "0002" });
  while (parent) {
    model.setGroupExpanded(parent.groupId, true);
    parent = snapshot.parentGroupOf({ kind: "group", groupId: parent.groupId });
  }
  return model;
}
