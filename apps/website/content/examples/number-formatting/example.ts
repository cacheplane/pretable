import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Money, accounting, and percent formats",
  description:
    "Revenue is money, Refunds is accounting with negatives in parentheses, and Margin is a percent. Each region's aggregates inherit the column's format with no callback.",
  files: ["RegionalSalesGrid.tsx", "columns.ts", "data.ts"],
  height: 368,
  compactHeight: 404,
});
