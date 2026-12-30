import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Matching and all-input summaries",
  description:
    "Filter Team from its header: matching hours change and all input hours stay at 64. Group by Team and collapse a group: both totals stay the same.",
  files: ["SummaryRowsGrid.tsx"],
  height: 376,
});
