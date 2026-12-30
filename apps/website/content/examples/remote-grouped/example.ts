import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Orders by region and customer",
  description:
    "Expand a region, then a customer, to load orders on demand. Compare the cache counts with the server totals or export every matching order, including those in collapsed groups.",
  files: [
    "RemoteGroupedGrid.tsx",
    "provider.ts",
    "columns.ts",
    "contract.ts",
    "grid.module.css",
  ],
  height: 600,
  compactHeight: 728,
});
