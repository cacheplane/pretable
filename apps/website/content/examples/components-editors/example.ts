import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Use your own editor controls",
  description:
    "Double-click a cell or press F2. Step the quantity, then save -1 to see a rejection and correct it. In Notes, Enter adds a line and Cmd/Ctrl+Enter saves. Escape cancels.",
  files: [
    "EditorControlsGrid.tsx",
    "EditorControls.tsx",
    "editor-controls.css",
  ],
  height: 284,
  compactHeight: 304,
});
