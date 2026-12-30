import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Expansion policy: through-depth",
  description:
    "The through-depth policy at depth 0 opens only the top level. Click a sector's arrow, or focus its row and press Arrow Right, to see its positions.",
  files: ["GroupExpansionGrid.tsx", "columns.ts", "data.ts"],
  height: 368,
  compactHeight: 408,
});
