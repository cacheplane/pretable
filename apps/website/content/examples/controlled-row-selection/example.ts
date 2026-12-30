import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Controlled row selection",
  description:
    "Check orders to act on them together. Mark shipped updates their status and clears the checkboxes. Selecting cells leaves the checked set alone.",
  files: ["ControlledOrdersGrid.tsx", "columns.ts", "data.ts"],
  height: 332,
  compactHeight: 384,
});
