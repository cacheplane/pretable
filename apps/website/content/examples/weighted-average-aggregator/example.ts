import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Custom aggregator: shares-weighted average price",
  description:
    "Avg price is the built-in average. VWAP weights it by Shares. Compare the two on a desk row, then drag Sector onto the panel to add a second level.",
  files: ["WeightedAverageGrid.tsx", "columns.ts", "data.ts"],
  height: 368,
  compactHeight: 388,
});
