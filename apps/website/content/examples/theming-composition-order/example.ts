import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Composition order",
  description:
    "Turn on the override, then toggle dark mode. The override wins in both, because it resolves after the theme.",
  files: ["CompositionOrderGrid.tsx", "columns.ts", "data.ts"],
  height: 320,
  compactHeight: 340,
});
