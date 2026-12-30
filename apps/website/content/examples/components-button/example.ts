import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Replacing a component",
  description:
    "One slot replaces every labeled button in the tool panel and filter dialog. Reset columns gets the danger style by branching on site. The icon buttons are still pretable's.",
  files: [
    "ComponentsGrid.tsx",
    "BrandButton.tsx",
    "brand-button.css",
    "columns.ts",
    "data.ts",
  ],
  height: 308,
  compactHeight: 324,
});
