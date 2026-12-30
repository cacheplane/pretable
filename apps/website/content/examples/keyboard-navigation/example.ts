import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Scroll follows focus",
  description:
    "Click a cell and press Cmd/Ctrl+End to jump to the last of 140 trades. The grid scrolls only far enough to show it, clear of the header and the pinned columns.",
  files: ["KeyboardNavGrid.tsx", "columns.ts", "data.ts"],
  height: 376,
  compactHeight: 396,
});
