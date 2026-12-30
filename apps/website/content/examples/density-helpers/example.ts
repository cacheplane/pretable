import { defineExample } from "../../../lib/docs/examples/define";

export default defineExample({
  title: "Reading density heights reactively",
  description:
    "The buttons set data-density on the boxed wrapper, and the first reading follows it. The second runs the same hook with null, reads the document root and stays put.",
  files: ["DensityHeightsDemo.tsx", "useDensityHeights.ts"],
  height: 236,
  compactHeight: 320,
});
