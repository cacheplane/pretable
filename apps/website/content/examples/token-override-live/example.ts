import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Live token override",
  description:
    "The buttons redefine --pretable-accent and --pretable-radius on a wrapper so that only this grid changes. A real app sets them at :root, after the theme import.",
  files: ["TokenOverrideGrid.tsx", "columns.ts", "data.ts"],
  height: 288,
  compactHeight: 308,
});
