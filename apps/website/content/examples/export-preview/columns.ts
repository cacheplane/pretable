import { numberFormats, type PretableColumn } from "@pretable/react";

import type { Order } from "./data";

export const columns: readonly PretableColumn<Order>[] = [
  {
    id: "id",
    header: "Order",
    widthPx: 100,
    filterable: false,
    sortable: false,
  },
  {
    id: "customer",
    header: "Customer",
    flex: 1,
    minWidthPx: 130,
    filterable: false,
    sortable: false,
  },
  {
    id: "total",
    header: "Total",
    type: "number",
    numberFormat: numberFormats.money({ currency: "USD" }),
    widthPx: 110,
    filterable: false,
    sortable: false,
  },
];
