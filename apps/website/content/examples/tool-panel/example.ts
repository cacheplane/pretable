import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "The columns section",
  description:
    "Uncheck a row to hide its column. Drag a grip, or focus it and press Shift+↑ or Shift+↓, to reorder. The ⋮ menu pins. Reset columns restores the first layout.",
  files: ["ToolPanelGrid.tsx", "columns.ts", "data.ts"],
  height: 368,
  compactHeight: 408,
});
