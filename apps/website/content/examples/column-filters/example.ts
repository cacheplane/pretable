import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Column filters",
  description:
    "Hover a header for its funnel; on touch it is always there. Status declares no options, so its checklist loads values from the rows. Total's between waits for both bounds.",
  files: ["ColumnFiltersGrid.tsx", "columns.ts", "data.ts"],
  height: 376,
  compactHeight: 412,
});
