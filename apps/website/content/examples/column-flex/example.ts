import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Fill the viewport with flex",
  description:
    "Key and Status are fixed. Summary and Owner share the rest 2:1, and never go under 160px and 110px.",
  files: ["ColumnFlexGrid.tsx", "columns.ts", "data.ts"],
  height: 296,
  compactHeight: 308,
});
