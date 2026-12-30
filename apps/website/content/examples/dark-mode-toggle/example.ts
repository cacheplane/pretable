import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Dark mode toggle",
  description:
    "The button sets the data-theme attribute on a wrapper so that only this grid goes dark. A real app sets it on the html element.",
  files: ["DarkModeToggleGrid.tsx", "columns.ts", "data.ts"],
  height: 312,
  compactHeight: 332,
});
