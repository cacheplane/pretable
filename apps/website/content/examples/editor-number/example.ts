import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Estimate task hours",
  description:
    "Double-click the estimate. The up and down arrows step by 0.5. Enter or Tab saves; Escape cancels. Try abc for an error, or clear the field to save null.",
  files: ["NumberEditingGrid.tsx"],
  height: 332,
});
