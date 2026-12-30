import {
  ADAPTER_LABEL,
  AUGUST_SCROLL_FILE,
  loadAugustBench,
  repoFile,
} from "../../bench/data";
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
        lede="Four grids scroll the same 3,000 rows of wrapped text. Lower is better in every column."
        size="home"
        title="Measured, with caveats."
      />
      <div
        aria-labelledby="measured-title"
        className="overflow-x-auto"
        role="region"
        tabIndex={0}
      >
        <table className="w-full min-w-[820px] border-collapse text-left text-ui whitespace-nowrap tabular-nums">
          <thead>
            <tr className="border-b border-rule-strong text-caption text-muted">
              <th className="py-3 pr-4 font-semibold" scope="col">
                Grid
              </th>
              {COLUMNS.map((column) => (
                <th
                  className="px-4 py-3 font-semibold"
                  key={column}
                  scope="col"
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                className={cx(
                  "border-b border-rule",
                  row.adapter === "pretable" && "font-semibold",
                )}
                key={row.adapter}
              >
                <th className="py-4 pr-4 font-semibold" scope="row">
                  {ADAPTER_LABEL[row.adapter]}
                </th>
                <td className="px-4 py-4">{span(row.frameMs, 1)}</td>
                <td className="px-4 py-4">{row.rowHeightErrorPx} px</td>
                <td className="px-4 py-4">{row.anchorShiftPx} px</td>
                <td className="px-4 py-4">
                  {row.domNodes.toLocaleString("en-US")}
                </td>
                <td className="px-4 py-4">{span(row.interactionMs.sort)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-8 grid max-w-[68ch] gap-4 text-pretty text-secondary">
        <p>
          TanStack Table matches pretable&apos;s scroll time on some runs, sorts
          faster and predicts row heights better. An earlier 20-run test put
          pretable and MUI X level on scroll time.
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
