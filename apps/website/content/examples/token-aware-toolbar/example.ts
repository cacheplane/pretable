import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Token-aware toolbar",
  description:
    "The toolbar is plain CSS that reads the --pretable-* tokens. Toggle dark mode and it repaints with the grid, because both read the same values.",
  files: ["TokenAwareToolbar.tsx", "toolbar.css", "columns.ts", "data.ts"],
  height: 264,
  compactHeight: 284,
});
