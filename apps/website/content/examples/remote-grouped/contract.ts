import type {
  PretableRemoteCapabilities,
  PretableRemoteQuery,
} from "@pretable/core";

export type OrderRow = {
  [Field in OrdersColumns[number] as Field["id"]]?: ReturnType<
    Field["accessor"]
  >;
};

export type OrdersColumns = readonly [
  { id: "id"; accessor: () => string; type: "text" },
  { id: "region"; accessor: () => string | null; type: "text" },
  { id: "customer"; accessor: () => string | number | null; type: "enum" },
  { id: "customerLabel"; accessor: () => string; type: "text" },
  { id: "amount"; accessor: () => number | null; type: "number" },
];
export type OrdersQuery = PretableRemoteQuery<OrdersColumns>;
export const ordersQuery: OrdersQuery = {
  source: "orders",
  authScope: "demo",
  schemaVersion: "1",
  registryVersion: "orders@1",
  comparison: "binary@1",
  locale: "en",
  filters: [],
  rowGroups: [{ columnId: "region" }, { columnId: "customer" }],
  sort: [
    {
      columnId: "amount",
      direction: "desc",
      nulls: "last",
      comparison: "binary@1",
    },
  ],
  groupSort: [
    {
      level: 0,
      by: "aggregate",
      aggregateId: "amount.sum@1",
      direction: "desc",
      nulls: "last",
      comparison: "binary@1",
    },
    {
      level: 1,
      by: "key",
      direction: "asc",
      nulls: "last",
      comparison: "binary@1",
    },
  ],
  aggregates: [{ columnId: "amount", id: "amount.sum@1" }],
  projection: ["id", "region", "customer", "customerLabel", "amount"],
};

export const regions = ["East", "North", "South", "West"] as const;

export const hostedCapabilities: PretableRemoteCapabilities = {
  rangeAccess: "ordinal",
  exactCounts: true,
  consistency: "immutable",
  fields: {
    id: { type: "text", operators: [] },
    region: { type: "text", operators: ["equals"] },
    customer: { type: "enum", operators: [] },
    customerLabel: { type: "text", operators: [] },
    amount: { type: "number", operators: [] },
  },
  comparisons: [ordersQuery.comparison],
  aggregates: ordersQuery.aggregates.map((a) => a.id),
  search: false,
  summaries: { filtered: "same-version", all: "same-version" },
  maxGroupDepth: 2,
  maxRangeSize: 20,
};

export function hostedQuery(
  region = "",
  direction: "asc" | "desc" = "desc",
): OrdersQuery {
  return {
    ...ordersQuery,
    filters: region
      ? [{ columnId: "region", operator: "equals", value: region }]
      : [],
    sort: [{ ...ordersQuery.sort[0]!, direction }],
  };
}

export const hostedExport = {
  registryVersion: ordersQuery.registryVersion,
  columns: ["id", "region", "customerLabel", "amount"],
} as const;
