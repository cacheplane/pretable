import type { Metadata } from "next";
import type { ReactNode } from "react";

import { JsonLd } from "../../lib/seo/JsonLd";
import { BENCH_PAGE_DESCRIPTOR } from "../../lib/seo/landing";
import { buildPageSchema, resolvePageMetadata } from "../../lib/seo/page";
import { DefinitionRows } from "../components/landing/DefinitionRows";
import { GridTable } from "../components/landing/GridTable";
import { LandingHero } from "../components/landing/LandingHero";
import { Button, Section, SectionHeading, TextLink } from "../components/ui";
import { AugustTable } from "./AugustTable";
import {
  ADAPTER_LABEL,
  ADAPTER_ORDER,
  type AdapterId,
  AUGUST_INTERACTION_FILE,
  AUGUST_SCROLL_FILE,
  readRepoJson,
  REPO_URL,
  repoFile,
} from "./data";

export const metadata: Metadata = resolvePageMetadata(BENCH_PAGE_DESCRIPTOR);

const HYPOTHESES_FILE =
  "status/milestones/2026-05-08-b2-comparative-bench.hypotheses.json";

const STREAMING_FILE =
  "status/milestones/2026-05-09-b2-s5-s7-cross-validation.hypotheses.json";

const HIGH_REPEAT_SCROLL_FILE =
  "status/milestones/2026-05-09-b2-h1-high-repeat-correction.json";

const HIGH_REPEAT_FILTER_FILE =
  "status/milestones/2026-05-11-interaction-borderline-high-repeat.json";

interface ScrollAdapterSummary {
  adapterId: string;
  status: string;
  sampleCount: number;
  metrics?: {
    scroll_frame_p95_ms?: number;
    row_height_error_p95_px?: number;
    blank_gap_frames?: number;
    long_tasks_count?: number;
    scroll_anchor_shift_backward_p95_px?: number;
    [k: string]: unknown;
  };
}

interface ScrollSummaryFile {
  runsetId: string;
  generatedAt: string;
  adapters: ScrollAdapterSummary[];
  /**
   * Which metrics this runset recorded a number for that the number cannot
   * support. See the block of the same name in the JSON for the full reasoning:
   * `row_height_error_p95_px` cannot detect anything on a grid whose cells
   * cannot wrap, and three of the four adapters here were not wrapping (#414).
   */
  metricApplicability?: {
    reason: string;
    notApplicable?: Record<string, string[]>;
  };
}

interface Hypothesis {
  id: string;
  status: string;
  summary: string;
  evidence: { adapterId: string; metrics: Record<string, unknown> }[];
}

interface MilestoneFile {
  hypotheses: Hypothesis[];
}

interface H1HighRepeatCorrectionFile {
  predecessor: string;
  evidenceSource: string;
  reason: string;
  highRepeatEvidence: {
    matrix: { repeats: number };
    perAdapter: Record<
      string,
      {
        n: number;
        mean_scroll_frame_p95_ms: number;
        sd_scroll_frame_p95_ms: number;
      }
    >;
    twoSigmaTest: {
      meanDiffPretableMinusMui: number;
      noiseFloor: number;
      verdict: "noise" | "real-pretable-slower" | "real-mui-slower";
    };
  };
  correctedH1: { id: string; status: string; summary: string };
}

interface ScrollRow {
  adapter: AdapterId;
  label: string;
  p95Ms: number;
  /**
   * `null` when the metric had no opinion about this adapter — NOT when it
   * scored zero. The two must never render the same way: one is a grid that laid
   * every row out correctly, the other is a grid that could not have been caught
   * getting it wrong.
   */
  rhePx: number | null;
  blankGaps: number;
  anchorShiftPx: number;
}

function loadScrollSummary(): {
  rows: ScrollRow[];
  filename: string;
  runsetId: string;
  rowHeightErrorApplicability: string | null;
} {
  const filename = "status/milestones/2026-05-08-b2-scroll-summary.json";
  const data = readRepoJson<ScrollSummaryFile>(filename);
  const notApplicableAdapters = new Set(
    data.metricApplicability?.notApplicable?.row_height_error_p95_px ?? [],
  );
  const rows = ADAPTER_ORDER.flatMap<ScrollRow>((adapter) => {
    const entry = data.adapters.find((a) => a.adapterId === adapter);
    if (!entry || entry.status !== "completed" || !entry.metrics) return [];
    const m = entry.metrics;
    if (m.scroll_frame_p95_ms == null || m.blank_gap_frames == null) {
      return [];
    }
    return [
      {
        adapter,
        label: ADAPTER_LABEL[adapter],
        p95Ms: m.scroll_frame_p95_ms,
        // A recorded value that the runset marks unsupportable is dropped here,
        // not further down: nothing below this line should be able to reach it.
        rhePx: notApplicableAdapters.has(adapter)
          ? null
          : (m.row_height_error_p95_px ?? null),
        blankGaps: m.blank_gap_frames,
        anchorShiftPx: m.scroll_anchor_shift_backward_p95_px ?? 0,
      },
    ];
  });
  return {
    rows,
    filename,
    runsetId: data.runsetId,
    rowHeightErrorApplicability:
      notApplicableAdapters.size > 0
        ? (data.metricApplicability?.reason ?? null)
        : null,
  };
}

function loadH1Hypothesis(): Hypothesis | undefined {
  return readRepoJson<MilestoneFile>(HYPOTHESES_FILE).hypotheses.find(
    (h) => h.id === "H1",
  );
}

function loadH1HighRepeatCorrection(): H1HighRepeatCorrectionFile {
  return readRepoJson<H1HighRepeatCorrectionFile>(HIGH_REPEAT_SCROLL_FILE);
}

interface InteractionAdapterRow {
  scriptName: "sort" | "filter-metadata" | "filter-text";
  interactionLatencyMs: number | null;
  settleDurationMs: number | null;
  sampleCount: number;
}

interface InteractionAdapterSummary {
  adapterId: string;
  rows: InteractionAdapterRow[];
}

interface InteractionSummaryFile {
  runsetId: string;
  generatedAt: string;
  scenarioId: string;
  scale: string;
  browserName: string;
  scripts: string[];
  adapters: InteractionAdapterSummary[];
}

interface InteractionRow {
  adapter: AdapterId;
  label: string;
  sortMs: number;
  filterMetadataMs: number;
  filterTextMs: number;
}

function loadInteractionSummary(): {
  rows: InteractionRow[];
  filename: string;
  runsetId: string;
} {
  const filename = "status/milestones/2026-05-10-b2-sort-filter-summary.json";
  const data = readRepoJson<InteractionSummaryFile>(filename);
  const rows = ADAPTER_ORDER.flatMap<InteractionRow>((adapter) => {
    const entry = data.adapters.find((a) => a.adapterId === adapter);
    if (!entry) return [];
    const sortRow = entry.rows.find((r) => r.scriptName === "sort");
    const fmRow = entry.rows.find((r) => r.scriptName === "filter-metadata");
    const ftRow = entry.rows.find((r) => r.scriptName === "filter-text");
    if (
      sortRow?.interactionLatencyMs == null ||
      fmRow?.interactionLatencyMs == null ||
      ftRow?.interactionLatencyMs == null
    ) {
      return [];
    }
    return [
      {
        adapter,
        label: ADAPTER_LABEL[adapter],
        sortMs: sortRow.interactionLatencyMs,
        filterMetadataMs: fmRow.interactionLatencyMs,
        filterTextMs: ftRow.interactionLatencyMs,
      },
    ];
  });
  return { rows, filename, runsetId: data.runsetId };
}

function interactionVerdictFor(
  row: InteractionRow,
  lowest: InteractionRow,
): string {
  if (row.adapter === lowest.adapter) return "Lowest total time";
  // Ranges only. At n=3 a gap of a millisecond is noise: a follow-up at n=20
  // put both pretable and TanStack anywhere from 8 to 42 ms on
  // filter-metadata, which this snapshot shows as a near tie.
  const ratios = [
    row.sortMs / lowest.sortMs,
    row.filterMetadataMs / lowest.filterMetadataMs,
    row.filterTextMs / lowest.filterTextMs,
  ].map((ratio) => ratio.toFixed(1));
  const low = ratios.reduce((x, y) => (Number(x) < Number(y) ? x : y));
  const high = ratios.reduce((x, y) => (Number(x) > Number(y) ? x : y));
  return low === high
    ? `${low} times pretable`
    : `${low} to ${high} times pretable`;
}

function verdictFor(
  row: ScrollRow,
  lowest: ScrollRow,
  parityAdapters: ReadonlySet<string>,
): string {
  const issues: string[] = [];
  if (row.blankGaps > 0) issues.push(`${row.blankGaps} blank gap`);
  // `null` is not "no drift". A metric with no opinion contributes no verdict in
  // either direction — it cannot clear the adapter and it cannot convict it.
  if (row.rhePx !== null && row.rhePx > 1) {
    issues.push(`row height drift ${row.rhePx}px`);
  }
  const issueStr = issues.length > 0 ? `; ${issues.join(", ")}` : "";
  // "Full quality pass" would be claiming a pass on a criterion this adapter was
  // never held to. Name the hole instead.
  const qualityPass =
    row.rhePx === null
      ? "quality pass on the measurable axes"
      : "full quality pass";

  // High-repeat data confirmed parity for these adapters — don't crown a
  // winner off n=3 noise.
  if (parityAdapters.has(row.adapter)) {
    return `Level at 20 runs (${qualityPass})${issueStr}`;
  }

  const ratio = row.p95Ms / lowest.p95Ms;
  if (row.adapter === lowest.adapter) {
    return `${row.p95Ms.toFixed(1)} ms; ${qualityPass}${issueStr}`;
  }
  const ratioStr =
    ratio < 1.05 ? "Level" : `${ratio.toFixed(1)} times the lowest`;
  return `${ratioStr}${issueStr}`;
}

/** Running text on this page, at one measure. */
function Prose({ children }: { children: ReactNode }) {
  return (
    <div className="max-w-[72ch] space-y-4 text-pretty text-secondary [&_code]:font-mono [&_code]:text-code [&_code]:wrap-anywhere [&_code]:text-ink [&_strong]:font-semibold [&_strong]:text-ink">
      {children}
    </div>
  );
}

const RUN_COMMAND = `git clone ${REPO_URL}.git
cd pretable
pnpm install
pnpm bench:matrix \\
  --project=chromium \\
  --adapters=pretable,ag-grid,tanstack,mui \\
  --scenarios=S2 --scripts=initial,scroll \\
  --scale=hypothesis --repeats=3
# Output: status/runsets/<timestamp>.hypotheses.json`;

export default function BenchPage() {
  const {
    rows: scrollRows,
    filename: scrollFile,
    runsetId,
    rowHeightErrorApplicability,
  } = loadScrollSummary();
  const h1Original = loadH1Hypothesis();
  const h1Correction = loadH1HighRepeatCorrection();
  const h1Status = h1Correction.correctedH1.status;
  const highRepeat = h1Correction.highRepeatEvidence;
  const parityAdapters = new Set(
    highRepeat.twoSigmaTest.verdict === "noise"
      ? Object.keys(highRepeat.perAdapter)
      : [],
  );
  const lowest = scrollRows.reduce((min, r) => (r.p95Ms < min.p95Ms ? r : min));
  const pretableRow = scrollRows.find((r) => r.adapter === "pretable");
  const pretableHighRepeat = highRepeat.perAdapter.pretable;
  const muiHighRepeat = highRepeat.perAdapter.mui;

  const { rows: interactionRows, filename: interactionFile } =
    loadInteractionSummary();
  const total = (r: InteractionRow) =>
    r.sortMs + r.filterMetadataMs + r.filterTextMs;
  const interactionLowest = interactionRows.reduce((min, r) =>
    total(r) < total(min) ? r : min,
  );

  return (
    <main>
      <JsonLd data={buildPageSchema(BENCH_PAGE_DESCRIPTOR)} />
      <LandingHero
        actions={
          <>
            <Button href={`${REPO_URL}/tree/main/apps/bench`} size="lg">
              See the benchmark code
            </Button>
            <TextLink href="/compare">Compare the features</TextLink>
          </>
        }
        lede="pretable beside AG Grid Community, MUI X Data Grid and TanStack Table, on the same data with the same script. Every number comes from a file in the repository."
        title="Bench results"
      />

      <Section id="august-2026">
        <SectionHeading
          align="left"
          lede="The most recent run with all four grids. Each one wraps its text here, which was not so in May."
          title="August 2026"
        />
        <AugustTable />
        <div className="mt-10">
          <Prose>
            <p>
              pretable was the only grid to hold one frame time across all 14
              scroll runs. The other three moved between two values, so we print
              the range they covered. A median would only say which value won
              that day. The screen drew 120 frames a second, so every frame time
              is a multiple of 8.3&nbsp;ms.
            </p>
            <p>
              <strong>MUI X scrolled a shorter table.</strong> Its Community
              package shows at most 100 rows to a page and has no setting to
              turn pages off. The other three scrolled all 3,000 rows. Read its
              frame time, row height error and content jump with that in mind.
            </p>
            <p>
              <strong>TanStack Table sorts and filters sooner.</strong> It took
              about half as long as pretable to show the first changed frame,
              and it rendered first. MUI X was level with pretable or slightly
              ahead. TanStack also measures every row, so its row heights are
              exact, and its content jumped 592 px while scrolling.
            </p>
            <p>
              pretable and AG Grid draw only the columns on screen. The other
              two drew all 40, which is most of the difference in cells. MUI X
              does this when row height is automatic. TanStack Virtual can do
              columns too, and our adapter uses it for rows only.
            </p>
            <p>
              All four grids have released new versions since. These numbers
              describe the versions in the table.
            </p>
          </Prose>
        </div>
      </Section>

      <Section id="may-2026">
        <SectionHeading
          align="left"
          lede="The first comparison, kept as it was measured. The August run replaces it."
          title="May 2026"
        />
        <Prose>
          <p>
            Runset <code>{runsetId}</code>, recorded with AG Grid 33, MUI X 7
            and TanStack Table 8. Chromium, scenario <code>S2</code>, three runs
            for each grid.
          </p>
          <p>
            <strong>This was not a like-for-like test.</strong> Our adapters for
            the other three grids ignored the instruction to wrap text and pin a
            column (<a href={`${REPO_URL}/issues/400`}>#400</a>, fixed in{" "}
            <a href={`${REPO_URL}/pull/415`}>#415</a> after this run). They were
            doing less work than pretable, so read their times with that in
            mind. MUI X also showed 100 rows to a page here, as in August.
          </p>
        </Prose>

        <h3 className="mt-16 text-h3">Scrolling</h3>
        <GridTable
          className="mt-6"
          columns={[
            "Grid",
            "Frame p95 (ms)",
            "Row height error (px)",
            "Blank gaps",
            "Verdict",
          ]}
          label="May 2026 scroll results"
          numeric
          textColumns={["Verdict"]}
          rows={scrollRows.map((r) => ({
            id: r.adapter,
            heading: r.label,
            cells: [
              r.p95Ms.toFixed(1),
              r.rhePx ?? "n/a",
              r.blankGaps,
              verdictFor(r, lowest, parityAdapters),
            ],
          }))}
        />
        <div className="mt-10">
          <Prose>
            {rowHeightErrorApplicability ? (
              <p>
                <strong>n/a</strong> in the row height column is not a zero. The
                measurement compares a row with the height its wrapped text
                needs, so it can only find a fault on a grid that wraps. In this
                runset only pretable was wrapping. We withdrew the other three
                figures instead of printing them as scores (
                <a href={`${REPO_URL}/issues/414`}>#414</a>).
              </p>
            ) : null}
            <p>
              pretable and MUI X were level on frame time. Twenty more runs gave
              pretable {pretableHighRepeat.mean_scroll_frame_p95_ms.toFixed(2)}{" "}
              ms (±&nbsp;{pretableHighRepeat.sd_scroll_frame_p95_ms.toFixed(2)})
              and MUI X {muiHighRepeat.mean_scroll_frame_p95_ms} ms (±&nbsp;
              {muiHighRepeat.sd_scroll_frame_p95_ms.toFixed(2)}). The table
              shows {pretableRow?.p95Ms.toFixed(1)} ms against{" "}
              {lowest.p95Ms.toFixed(1)} ms, and that gap is inside the noise.
            </p>
            <p>
              Our first check of this run recorded the scroll hypothesis, H1, as{" "}
              <code>{h1Original?.status ?? "missing"}</code>. After the extra
              runs it reads <code>{h1Status}</code>.
            </p>
          </Prose>
        </div>

        <h3 className="mt-16 text-h3">Sorting and filtering</h3>
        <GridTable
          className="mt-6"
          columns={[
            "Grid",
            "Sort (ms)",
            "Filter by value (ms)",
            "Filter by text (ms)",
            "Verdict",
          ]}
          label="May 2026 sort and filter results"
          numeric
          textColumns={["Verdict"]}
          rows={interactionRows.map((r) => ({
            id: r.adapter,
            heading: r.label,
            cells: [
              r.sortMs.toFixed(1),
              r.filterMetadataMs.toFixed(1),
              r.filterTextMs.toFixed(1),
              interactionVerdictFor(r, interactionLowest),
            ],
          }))}
        />
        <div className="mt-10">
          <Prose>
            <p>
              The time from the action to the first changed frame. pretable had
              the lowest total here, level with TanStack on filtering by value.
              The August run did not repeat that result: with all four grids
              wrapping and pinning, TanStack was ahead on all three.
            </p>
            <p>
              Twenty more runs put pretable at 17.51&nbsp;±&nbsp;2.44 ms on
              filtering by value and 16.79&nbsp;±&nbsp;0.31 ms on filtering by
              text. That is slightly over one 60 Hz frame each time.
            </p>
          </Prose>
        </div>
      </Section>

      <Section id="streaming">
        <SectionHeading align="left" title="Streaming" />
        <Prose>
          <p>
            In May 2026 we sent 1,000 and then 25,000 cell updates a second,
            three runs at each rate. Over both rates together, pretable and AG
            Grid each held a 9.2&nbsp;ms frame at the 95th percentile with no
            long tasks. AG Grid had no frames over budget. pretable had one in a
            typical run and four in its worst.
          </p>
          <p>
            So pretable is not ahead of AG Grid on raw update speed. The run was
            set up for all four grids, but{" "}
            <a href={repoFile(STREAMING_FILE)}>the streaming results file</a>{" "}
            holds results for pretable and AG Grid only, and we make no claim
            about the other two.
          </p>
        </Prose>
      </Section>

      <Section id="method">
        <SectionHeading align="left" title="How we measure" />
        <DefinitionRows
          rows={[
            {
              title: "Same data, same script",
              detail:
                "Every grid gets the same 3,000 generated rows and the same scripted scroll, sort and filter, in a real Chromium. MUI X Community splits them into pages of 100.",
            },
            {
              title: "Settings, and one change",
              detail:
                "AG Grid runs with its Quartz theme and Community modules. MUI X runs its Community DataGrid. TanStack Table runs with TanStack Virtual. Each has sorting and filtering on and, since August, wraps the same three columns. We set AG Grid’s wrapped-cell line height to 1.5 to match the others. Without it, its row height error was 264 px instead of 120.",
            },
            {
              title: "The component you install",
              detail: (
                <>
                  The pretable adapter renders{" "}
                  <a href="/docs/grid/pretable-surface">PretableSurface</a>, the
                  same component as the live grids on this site.
                </>
              ),
            },
            {
              title: "One machine",
              detail:
                "The August runs used one 10-core machine. Expect other times on yours, and run it yourself if a decision depends on it.",
            },
          ]}
        />
      </Section>

      <Section id="run-it">
        <SectionHeading
          align="left"
          lede={
            <>
              This repeats the scroll and first render tests, three runs for
              each grid. For the rest, add sort, filter-metadata or filter-text
              to <span className="whitespace-nowrap">--scripts</span>, and raise{" "}
              <span className="whitespace-nowrap">--repeats</span>.
            </>
          }
          title="Run it yourself"
        />
        <div
          aria-label="Commands to run the bench"
          className="landing-code overflow-x-auto rounded-code bg-code-bg p-5 text-code-fg md:p-6"
          role="region"
          tabIndex={0}
        >
          <pre className="font-mono text-code">
            <code>{RUN_COMMAND}</code>
          </pre>
        </div>
      </Section>

      <Section id="raw-data">
        <SectionHeading align="left" title="Raw data" />
        <DefinitionRows
          rows={[
            { title: "August scrolling", file: AUGUST_SCROLL_FILE },
            {
              title: "August sort, filter and first render",
              file: AUGUST_INTERACTION_FILE,
            },
            { title: "May scrolling", file: scrollFile },
            { title: "May sort and filter", file: interactionFile },
            { title: "May scrolling, 20 runs", file: HIGH_REPEAT_SCROLL_FILE },
            {
              title: "May filtering, 20 runs",
              file: HIGH_REPEAT_FILTER_FILE,
            },
            { title: "May streaming", file: STREAMING_FILE },
            { title: "May hypothesis report", file: HYPOTHESES_FILE },
          ].map(({ title, file }) => ({
            title,
            detail: (
              // Alone on its line, so it gets a full touch target.
              <a
                className="-my-3 inline-block py-3 text-accent-strong underline decoration-1 underline-offset-[3px] hover:text-accent-strong-hover"
                href={repoFile(file)}
              >
                <code className="font-mono text-code wrap-anywhere">
                  {file.replace("status/milestones/", "")}
                </code>
              </a>
            ),
          }))}
        />
      </Section>
    </main>
  );
}
