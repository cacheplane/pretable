import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Multi-column sort cascade",
  description:
    "Click Status, then Shift+click Region and Total. Each header shows its place in the order. Shift+click Region twice more to remove it and renumber Total.",
  files: ["MultiColumnSortGrid.tsx", "columns.ts", "data.ts"],
  height: 396,
  compactHeight: 416,
});
