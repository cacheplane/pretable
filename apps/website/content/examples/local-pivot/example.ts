import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Average order value by region and quarter",
  description:
    "Choose Pivot, then open a figure to inspect its orders. Add an order without an amount or load 201 orders to try paging.",
  files: ["OrderPivot.tsx", "orders.ts", "scope.ts"],
  height: 600,
});
