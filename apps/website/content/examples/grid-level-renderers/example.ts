import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Grid-level cell and header renderers",
  description:
    "The surface's own renderBodyCell draws Priority and Status, in place of a render hook on each column. It suits a wrapper component that owns the look of every column.",
  files: ["TicketGrid.tsx", "columns.ts", "data.ts"],
  height: 288,
  compactHeight: 328,
});
