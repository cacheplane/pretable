import {
  ADAPTER_LABEL,
  AUGUST_SCROLL_FILE,
  loadAugustBench,
  repoFile,
} from "../../bench/data";
import { ScrollRegion } from "../docs/mdx/ScrollRegion";
import { cx, Section, SectionHeading, TextLink } from "../ui";

const COLUMNS = [
  "Scroll frame, p95",
  "Row height error",
  "Scroll shift",
  "Page nodes, peak",
  "Sort",
];

const span = ([low, high]: readonly [number, number], digits = 0) =>
  low === high
    ? `${low.toFixed(digits)} ms`
    : `${low.toFixed(digits)} to ${high.toFixed(digits)} ms`;

export function Measured() {
  const rows = loadAugustBench();
  return (
    <Section aria-labelledby="measured-title">
      <SectionHeading
        id="measured-title"
        lede="Four grids scroll the same 3,000 rows of wrapped text. Lower is better throughout."
        size="home"
        title="Measured, with caveats."
      />
      {/* From 768px a table. Below that each grid is a block of labelled rows,
          and the roles keep it a table to a screen reader. */}
      <ScrollRegion label="Measured, with caveats.">
        <table
          className="w-full border-collapse text-left text-ui tabular-nums max-md:block"
          role="table"
        >
          <thead className="max-md:sr-only" role="rowgroup">
            <tr
              className="border-b border-rule-strong text-caption text-muted"
              role="row"
            >
              <th
                className="py-3 pr-3 align-bottom font-semibold"
                role="columnheader"
                scope="col"
              >
                Grid
              </th>
              {COLUMNS.map((column) => (
                <th
                  className="py-3 pl-3 align-bottom font-semibold lg:pl-8"
                  key={column}
                  role="columnheader"
                  scope="col"
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody
            className="max-md:grid max-md:gap-6 md:whitespace-nowrap"
            role="rowgroup"
          >
            {rows.map((row) => (
              <tr
                className={cx(
                  "border-rule max-md:block max-md:border-t max-md:pt-4 md:border-b",
                  row.adapter === "pretable" && "font-semibold",
                )}
                key={row.adapter}
                role="row"
              >
                <th
                  className="font-semibold max-md:mb-1 max-md:block max-md:text-body md:py-4 md:pr-3"
                  role="rowheader"
                  scope="row"
                >
                  {ADAPTER_LABEL[row.adapter]}
                </th>
                {[
                  span(row.frameMs, 1),
                  `${row.rowHeightErrorPx} px`,
                  `${row.anchorShiftPx} px`,
                  row.domNodes.toLocaleString("en-US"),
                  span(row.interactionMs.sort),
                ].map((value, index) => (
                  <td
                    className="max-md:flex max-md:justify-between max-md:gap-4 max-md:py-1 md:py-4 md:pl-3 lg:pl-8"
                    key={COLUMNS[index]}
                    role="cell"
                  >
                    <span
                      aria-hidden
                      className="font-normal text-muted md:hidden"
                    >
                      {COLUMNS[index]}
                    </span>
                    {value}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
      <div className="mt-8 grid max-w-[68ch] gap-4 text-pretty text-secondary">
        <p>
          TanStack Table matches pretable’s scroll time on some runs, sorts
          faster and predicts row heights better. An earlier 20-run test put
          pretable and MUI&nbsp;X level on scroll time.
        </p>
        <p>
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
