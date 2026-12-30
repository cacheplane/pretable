import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "A grid whose filtering and sorting happen on the server",
  description:
    "Click a header or open a funnel. Each is one request to a real endpoint with a 500ms delay, and the server filters and orders the rows.",
  files: ["ServerDataGrid.tsx", "columns.ts", "fetch-rows.ts"],
  height: 376,
  compactHeight: 396,
});
