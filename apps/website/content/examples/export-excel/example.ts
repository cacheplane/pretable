import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Export orders to Excel",
  description:
    "Download the order table or switch to Pivot to compare counts and average amounts by quarter.",
  files: ["ExcelOrders.tsx", "access.ts", "orders.ts", "orders.module.css"],
  height: 444,
  compactHeight: 496,
});
