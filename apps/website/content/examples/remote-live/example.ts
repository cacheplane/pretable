import { defineExample } from "../../../lib/docs/examples/define";
export default defineExample({
  title: "Live parcel rates",
  description:
    "Expand a region to follow two stations. Pause for six seconds, then resume to see the stations, region and total update together.",
  files: ["demo.tsx", "provider.ts", "contract.ts", "grid.module.css"],
  height: 384,
});
