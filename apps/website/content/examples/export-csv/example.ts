import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Export CSV",
  description:
    "With nothing checked, Export CSV downloads every row. Check a few first and it downloads only those.",
  files: ["ExportCsvGrid.tsx", "columns.ts", "data.ts"],
  height: 348,
  compactHeight: 356,
});
