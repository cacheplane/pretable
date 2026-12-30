import { AUGUST_METRICS } from "../../bench/AugustTable";
import {
  ADAPTER_LABEL,
  AUGUST_SCROLL_FILE,
  loadAugustBench,
  repoFile,
} from "../../bench/data";
import { GridTable } from "../landing/GridTable";
import { Section, SectionHeading, TextLink } from "../ui";

/** The scrolling results and sort. /bench has the other rows. */
const SHOWN = 6;

export function Measured() {
  const grids = loadAugustBench();
  const tanstack = grids.find(({ adapter }) => adapter === "tanstack")!;
  return (
    <Section aria-labelledby="measured-title">
      <SectionHeading
        id="measured-title"
        lede="Four grids get the same 3,000 rows of wrapped text. MUI X’s free version scrolls them 100 at a time."
        size="home"
        title="Measured, with caveats"
      />
      <GridTable
        columns={[
          "Lower is better",
          ...grids.map(({ adapter }) => ADAPTER_LABEL[adapter]),
        ]}
        label="August 2026 results for four grids"
        numeric
        rows={AUGUST_METRICS.slice(0, SHOWN).map(({ heading, cell }) => ({
          id: heading,
          heading,
          cells: grids.map(cell),
        }))}
      />
      <div className="mt-8 grid gap-x-card-gap gap-y-4 text-pretty text-secondary lg:grid-cols-2">
        <p className="lg:pr-12">
          TanStack Table matches pretable’s scroll time on some runs and sorts
          faster. It measures every row, so its heights are exact, and its
          content jumped by {tanstack.anchorShiftPx}&nbsp;px while scrolling.
        </p>
        <p className="lg:pr-12">
          These numbers are from August 2026, on one machine in Chromium, with
          pretable 0.10.0. Every grid here has had releases since.
        </p>
      </div>
      <div className="mt-4 flex flex-wrap gap-x-6">
        <TextLink href="/bench">See the benchmarks</TextLink>
        <TextLink href={repoFile(AUGUST_SCROLL_FILE)}>
          Read the raw results
        </TextLink>
      </div>
    </Section>
  );
}
