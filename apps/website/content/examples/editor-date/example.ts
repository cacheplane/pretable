import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Set an invoice due date",
  description:
    "Double-click the due date. Choose a day, or type YYYY-MM-DD and press Enter or Tab. Escape cancels. Try 2026-02-30 for an error, or clear the field to save null.",
  files: ["DateEditingGrid.tsx"],
  height: 512,
});
