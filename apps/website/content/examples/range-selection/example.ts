import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Range selection",
  description:
    "Click a cell, then Shift+click, Cmd/Ctrl+click or drag to select ranges. Check a row and the second line below the grid changes instead of the first.",
  files: ["RangeSelectionGrid.tsx", "columns.ts", "data.ts"],
  height: 384,
  compactHeight: 424,
});
