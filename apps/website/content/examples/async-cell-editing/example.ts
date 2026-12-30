import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Async cell editing",
  description:
    "Set Quantity to a negative number. The save runs for 800ms and then fails: the error shows in the cell, the editor stays open, and Enter retries.",
  files: ["AsyncEditingGrid.tsx", "columns.ts", "data.ts"],
  height: 276,
  compactHeight: 320,
});
