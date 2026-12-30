import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Paste and validate inventory quantities",
  description:
    "Copy the text box with Cmd/Ctrl+A, then Cmd/Ctrl+C. Click the first Quantity cell and paste. Only 24 is valid at first; the other quantities stay unchanged.",
  files: ["PasteValidationGrid.tsx", "columns.ts", "data.ts"],
  height: 716,
});
