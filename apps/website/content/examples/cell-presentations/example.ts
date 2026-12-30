import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Cell presentations",
  description:
    "Position is a PretableEntity, Day P&L a PretableDelta, Settlement a PretableStatus and Flag a PretableBadge. None of them relies on color alone.",
  files: ["CellPresentationsGrid.tsx", "columns.tsx", "data.ts"],
  height: 428,
  compactHeight: 448,
});
