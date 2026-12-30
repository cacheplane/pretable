import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Custom cell editor",
  description:
    "Edit the priority of Draft proposal, choose High and press Enter to see a rejected save. Choose Medium or Low to retry. Escape cancels, and leaving the field saves in place.",
  files: [
    "CustomEditorGrid.tsx",
    "PriorityEditor.tsx",
    "columns.tsx",
    "data.ts",
  ],
  height: 256,
  compactHeight: 268,
});
