import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Invoice due dates",
  description:
    "Switch locales: the display changes and the stored date does not. Sort by due date: INV-104 has none and stays last in both directions.",
  files: ["InvoiceDatesGrid.tsx", "columns.ts", "data.ts"],
  height: 352,
  compactHeight: 396,
});
