import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Quick Filter in Orders",
  description: "Type Q2, then add $20. Compare Matching rows with All rows.",
  files: ["OrdersGrid.tsx", "orders.ts", "orders.module.css"],
  height: 450,
  compactHeight: 548,
});
