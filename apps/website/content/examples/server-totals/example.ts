import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "One result set, three claims about how many rows it has",
  description:
    "The buttons change only how sure the server says it is of the count. The same 480 orders come back every time. Watch the export scope and aria-rowcount.",
  files: ["TotalsGrid.tsx", "columns.ts", "fetch-rows.ts"],
  height: 448,
  compactHeight: 508,
});
