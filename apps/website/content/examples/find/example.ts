import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Find in Orders",
  description:
    "Choose Find, type $20 and choose Next. Press Escape to continue in order 0003.",
  files: ["OrdersGrid.tsx", "orders.ts", "orders.module.css"],
  height: 438,
  compactHeight: 560,
});
