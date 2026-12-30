import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Check matching orders by group",
  description:
    "Check West, open Seattle and uncheck order 0003. Choose All statuses to see which orders stay checked.",
  files: ["OrdersGrid.tsx", "orders.ts", "orders.module.css"],
  height: 552,
  compactHeight: 612,
});
