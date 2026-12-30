import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "A custom section",
  description:
    "The rail holds Columns, a custom Actions section and Filters. The Actions buttons scroll the grid to either end or download it as CSV, through the handle from onGridReady.",
  files: ["CustomSectionGrid.tsx", "columns.ts", "data.ts"],
  height: 348,
  compactHeight: 364,
});
