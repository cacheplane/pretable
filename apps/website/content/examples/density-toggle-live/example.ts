import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Density toggle",
  description:
    "The buttons set data-density on a wrapper so that only this grid changes. A real app sets it on the html element. Cell padding and row height move together.",
  files: ["DensityToggleGrid.tsx", "columns.ts", "data.ts"],
  height: 340,
  compactHeight: 412,
});
