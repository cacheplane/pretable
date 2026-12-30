import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Apply to selection in Orders",
  description: "Set three orders to Ready, then undo the entire change.",
  files: ["OrdersGrid.tsx", "orders.ts", "orders.module.css"],
  height: 540,
  compactHeight: 640,
});
