import type { PretableColumn } from "@pretable/react";
import type { OrderRow } from "./contract";

// Groups display the server's label in the first column. Leaves show the order ID.
export const columns: readonly PretableColumn<OrderRow>[] = [
  { id: "id", header: "Region / Customer", minWidthPx: 180 },
  {
    id: "amount",
    header: "Amount",
    widthPx: 108,
    type: "number",
    numberFormat: {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0,
    },
  },
];
