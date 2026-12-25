import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Order counts and average value by quarter",
  description:
    "Choose Pivot, then Compare measures. Open West’s $40 average to inspect all four orders.",
  files: ["OrderPivot.tsx", "orders.ts", "scope.ts"],
  height: 688,
});
