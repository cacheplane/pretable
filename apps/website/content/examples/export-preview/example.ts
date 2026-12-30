import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Preview a CSV export",
  height: 604,
  description:
    "Choose columns, headers and a delimiter, then preview. Download saves exactly the file you previewed, so preview again after changing a setting.",
  files: ["ExportPreviewGrid.tsx", "columns.ts", "data.ts"],
});
