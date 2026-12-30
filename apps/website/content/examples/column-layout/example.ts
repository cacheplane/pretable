import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Resize, reorder, and pin",
  description:
    "Drag a header to reorder it, or its right edge to resize; double-click the edge for auto width. Drag a column into or out of a pinned group to change its pin. Resizing needs a mouse or trackpad.",
  files: ["ColumnLayoutGrid.tsx", "columns.ts", "data.ts"],
  height: 344,
  compactHeight: 404,
});
