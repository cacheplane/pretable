import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Move a task through its workflow",
  description:
    "Double-click the status and choose In progress to save in_progress. Enter or Tab saves; Escape cancels. Try unknown for an error, or clear the field to save null.",
  files: ["EnumEditingGrid.tsx"],
  height: 392,
});
