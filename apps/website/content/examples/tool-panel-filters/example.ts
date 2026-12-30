import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "The filters section",
  description:
    "Press + filter and switch it to Sector, then open that header's funnel: the same filter is there. + group nests a list, and its and / or button joins the conditions.",
  files: ["FilterBuilderGrid.tsx", "columns.ts", "data.ts"],
  height: 436,
  compactHeight: 476,
});
