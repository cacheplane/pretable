import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Selection statistics",
  description:
    "Drag across the three $20 amounts or choose an example. Compare the selection with the total for all five West orders.",
  files: ["OrdersGrid.tsx", "orders.ts", "presets.ts", "orders.module.css"],
  height: 540,
});
