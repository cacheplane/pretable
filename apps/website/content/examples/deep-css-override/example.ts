import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Deep CSS override",
  description:
    "Click a cell to select it, and hover a column edge for the resize handle. Plain selectors recolor both and uppercase the header, with no !important.",
  files: [
    "DeepCssOverrideGrid.tsx",
    "deep-override.css",
    "columns.ts",
    "data.ts",
  ],
  height: 296,
  compactHeight: 356,
});
