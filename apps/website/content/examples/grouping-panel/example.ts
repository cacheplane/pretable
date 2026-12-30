import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Drag-to-group panel",
  description:
    "Drag a header onto the strip to add a level, or drag a chip to reorder. ✕ or Delete removes a level. Click a group's arrow to collapse it.",
  files: ["GroupingPanelGrid.tsx", "columns.ts", "data.ts"],
  height: 396,
});
