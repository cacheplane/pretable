import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Batch editing in Orders",
  description: "Review three changes together, save them and undo in one step.",
  files: ["OrdersGrid.tsx", "orders.ts", "orders.module.css"],
  height: 560,
});
