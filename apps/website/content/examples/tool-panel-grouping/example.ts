import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "The grouping section",
  description:
    "Press + Add group to group by Sector inside Desk. Drag a grip to reorder and ✕ to remove. The strip above the header follows, because both show one model.",
  files: ["GroupingSectionGrid.tsx", "columns.ts", "data.ts"],
  height: 408,
  compactHeight: 448,
});
