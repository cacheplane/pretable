import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "An explicit dataState lifecycle over a real endpoint",
  description:
    'A customer search against a real endpoint with a 500ms delay. Search for "fail" to see the error phase. The rows on screen stay clickable and sortable throughout.',
  files: ["DataStateGrid.tsx", "columns.ts", "search-orders.ts"],
  height: 416,
  compactHeight: 428,
});
