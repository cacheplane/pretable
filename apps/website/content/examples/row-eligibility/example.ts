import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Check eligible orders",
  description:
    "Put Meridian on hold, then release it. Its amount stays in West’s total and its checkbox stays empty.",
  files: ["Orders.tsx", "data.ts", "orders.module.css"],
  height: 570,
});
