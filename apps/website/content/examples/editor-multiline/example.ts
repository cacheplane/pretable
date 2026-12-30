import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Write a handoff note",
  description:
    "Double-click the note. Enter adds a line; Cmd/Ctrl+Enter or Tab saves; Escape cancels. The saved JSON shows each line break as an escape.",
  files: ["MultilineEditingGrid.tsx"],
  height: 352,
});
