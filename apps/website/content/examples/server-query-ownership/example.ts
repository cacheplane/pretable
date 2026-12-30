import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Reporting the query without controlling it",
  description:
    'Sort a header or apply a funnel, and the request count rises by one. Filter Customer for "fail" to see a failed request keep the rows already on screen.',
  files: ["NotifyOnlyGrid.tsx", "columns.ts", "fetch-rows.ts"],
  height: 376,
  compactHeight: 396,
});
