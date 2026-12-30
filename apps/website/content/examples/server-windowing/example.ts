import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "A hundred rows at a time, out of four hundred and eighty",
  description:
    "Scroll to the bottom and keep going. The grid asks for the next 100 orders and drops the last block, so the position climbs and the rows in memory do not.",
  files: ["WindowedGrid.tsx", "columns.ts", "fetch-rows.ts"],
  height: 376,
  compactHeight: 436,
});
