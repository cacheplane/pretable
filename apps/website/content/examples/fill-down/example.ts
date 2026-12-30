import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Fill Down in Orders",
  description:
    "Review the top priority, fill the cells below it and undo the changes together.",
  files: ["PriorityGrid.tsx", "orders.ts", "orders.module.css"],
  height: 504,
  compactHeight: 652,
});
