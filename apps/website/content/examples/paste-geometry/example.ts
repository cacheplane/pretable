import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Anchor, tile, and clip",
  description:
    "Copy the block and paste it on one cell to write it once. Select Symbol and Qty across four rows to tile it. Paste on the last row to see the overflow reported and added as a new row.",
  files: ["PasteGeometryGrid.tsx", "columns.ts", "data.ts"],
  height: 276,
  compactHeight: 412,
});
