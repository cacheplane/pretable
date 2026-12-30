import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "A complete custom theme",
  description:
    "This grid takes its theme from brand.css, scoped to a wrapper class so that it stays out of the rest of the page. A real app defines the same tokens at :root.",
  files: ["brand.css", "CustomThemeGrid.tsx", "columns.ts", "data.ts"],
  height: 256,
  compactHeight: 268,
});
