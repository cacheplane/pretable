import { AUGUST_METRICS, augustCells } from "../../bench/AugustTable";
import {
  ADAPTER_LABEL,
  AUGUST_SCROLL_FILE,
  augustVersions,
  loadAugustBench,
  repoFile,
} from "../../bench/data";
import { GridTable } from "../landing/GridTable";
import { Section, SectionHeading, TextLink } from "../ui";

/** The scrolling results and sort. /bench has the other rows. */
const SHOWN = 6;

export function Measured() {
  const grids = loadAugustBench();
  return (
    <Section aria-labelledby="measured-title">
      <SectionHeading
        id="measured-title"
        lede={`Four grids get the same 3,000 rows of wrapped text: ${augustVersions(grids)}. MUI X’s free version scrolls them 100 at a time.`}
        size="home"
        title="Measured"
      />
      <GridTable
        columns={[
          "Lower is better",
          ...grids.map(({ adapter }) => ADAPTER_LABEL[adapter]),
        ]}
        label="August 2026 results for four grids"
        numeric
        rows={AUGUST_METRICS.slice(0, SHOWN).map((metric) => ({
          id: metric.heading,
          heading: metric.heading,
          cells: augustCells(metric, grids),
        }))}
      />
      <div className="mt-6 flex flex-wrap gap-x-6">
        <TextLink href="/bench">See the benchmarks</TextLink>
        <TextLink href={repoFile(AUGUST_SCROLL_FILE)}>
          Read the raw results
        </TextLink>
      </div>
    </Section>
  );
}
