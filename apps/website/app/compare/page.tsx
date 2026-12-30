import type { Metadata } from "next";

import { JsonLd } from "../../lib/seo/JsonLd";
import { COMPARE_PAGE_DESCRIPTOR } from "../../lib/seo/landing";
import { buildPageSchema, resolvePageMetadata } from "../../lib/seo/page";
import { AugustTable } from "../bench/AugustTable";
import { BenchWorkloadDemo } from "../components/landing/BenchWorkloadDemo";
import { CtaSection } from "../components/landing/CtaSection";
import { DefinitionRows } from "../components/landing/DefinitionRows";
import { GridTable } from "../components/landing/GridTable";
import { LandingHero } from "../components/landing/LandingHero";
import {
  Button,
  FactsList,
  Section,
  SectionHeading,
  TextLink,
} from "../components/ui";

export const metadata: Metadata = resolvePageMetadata(COMPARE_PAGE_DESCRIPTOR);

/**
 * Competitor cells say only what our own bench adapters rely on, checked
 * against the packages they install (apps/bench/src/*-adapter.tsx). A feature
 * we have not checked in all four grids belongs in ONLY_CHECKED_HERE instead.
 */
const FEATURES = [
  {
    heading: "What you get",
    cells: [
      "A React component, and a headless core you can use alone",
      "A React component",
      "A React component",
      "A headless library. You write the markup",
    ],
  },
  {
    heading: "Sorting and filtering",
    cells: [
      "Included",
      "Included",
      "One sort column and one filter at a time. More need the Pro plan",
      "Logic included. You build the controls",
    ],
  },
  {
    heading: "Wrapped text",
    cells: [
      "One column setting. Heights are estimated before the row is drawn, then corrected",
      "Two column settings. Heights are corrected after the row is drawn",
      "Automatic row height",
      "Rows measured by TanStack Virtual, a second package",
    ],
  },
  {
    heading: "Drawing only what is visible",
    cells: [
      "Rows and columns",
      "Rows and columns",
      "Rows and columns. With automatic row height, as in our test, it draws every column",
      "Rows and columns, with TanStack Virtual. Our adapter uses it for rows only",
    ],
  },
  {
    heading: "Pinned columns",
    cells: [
      "Included",
      "Included",
      "Paid plan (Pro)",
      "Logic included. You write the styles",
    ],
  },
  {
    heading: "Row grouping and totals",
    cells: [
      "Included",
      "Paid plan (Enterprise)",
      "Paid plan (Premium)",
      "Logic included. You build the rows",
    ],
  },
  {
    heading: "License",
    cells: ["MIT", "MIT", "MIT", "MIT"],
  },
] as const;

const ONLY_CHECKED_HERE = [
  {
    title: "Rejected writes",
    detail: "An invalid update is refused, reported, and leaves the grid up.",
    href: "/agents",
  },
  {
    title: "Stream adapter",
    detail: "Turns model output or any async source into batched row updates.",
    href: "/streaming",
  },
  {
    title: "Cell ranges",
    detail: "Select, copy and paste blocks of cells, as in a spreadsheet.",
    href: "/docs/grid/clipboard",
  },
  {
    title: "CSV and Excel export",
    detail: "The CSV export reports any rows it left out.",
    href: "/docs/grid/excel-export",
  },
  {
    title: "Undo and redo",
    detail: "For cell edits and pastes, with conflict checks.",
    href: "/docs/grid/undo-redo",
  },
  {
    title: "Pivot tables",
    detail: "Up to four measures. Open a total to see its rows.",
    href: "/docs/grid/pretable-surface#local-pivots-and-drill-through",
  },
];

export default function ComparePage() {
  return (
    <main>
      <JsonLd data={buildPageSchema(COMPARE_PAGE_DESCRIPTOR)} />
      <LandingHero
        actions={
          <>
            <Button href="#measured" size="lg">
              See the numbers
            </Button>
            <TextLink href="/bench">How we measure</TextLink>
          </>
        }
        lede="What each grid includes, what we measured on wrapped text, and where pretable is level or behind."
        title="pretable beside three other grids"
      >
        <BenchWorkloadDemo />
      </LandingHero>

      <Section id="features">
        <SectionHeading
          align="left"
          lede="The free version of each package, which is what our bench runs."
          title="What each grid includes"
        />
        <GridTable
          caption={
            <>
              Taken from the adapters in{" "}
              <a href="https://github.com/cacheplane/pretable/tree/main/apps/bench/src">
                our bench
              </a>
              , which ran AG Grid 36, MUI X Data Grid 9 and TanStack Table 9 in
              August 2026. Newer versions may differ. If a cell is wrong or out
              of date, please{" "}
              <a href="https://github.com/cacheplane/pretable/issues">
                open an issue
              </a>
              .
            </>
          }
          columns={[
            "Feature",
            "pretable",
            "AG Grid Community",
            "MUI X Data Grid",
            "TanStack Table",
          ]}
          label="Features of four grids"
          rows={FEATURES.map(({ heading, cells }) => ({
            id: heading,
            heading,
            cells,
          }))}
        />
      </Section>

      <Section id="measured">
        <SectionHeading
          align="left"
          lede="Long text in three columns, scrolled, sorted and filtered. pretable was at version 0.10 at the time."
          title="What we measured"
        />
        <AugustTable />
        <div className="mt-4">
          <TextLink href="/bench#august-2026">
            Results, method and raw data
          </TextLink>
        </div>
      </Section>

      <Section id="behind">
        <SectionHeading
          align="left"
          lede="Four things to weigh before you choose pretable."
          title="Where pretable is level or behind"
        />
        <DefinitionRows
          rows={[
            {
              title: "TanStack Table responds sooner",
              detail:
                "It showed a sort or a filter in about half the time pretable took, and it rendered first. MUI X was level with pretable or slightly ahead.",
            },
            {
              title: "Row heights are close, and not exact",
              detail:
                "pretable was off by 4 px at the 95th percentile. TanStack measures every row and was off by none. MUI X was off by 1.1 px.",
            },
            {
              title: "Raw update speed is no advantage",
              detail:
                "In May 2026, over runs at 1,000 and 25,000 cell updates a second, pretable and AG Grid both held 9.2 ms frames at the 95th percentile. AG Grid had no frames over budget; pretable had one in a typical run.",
            },
            {
              title: "pretable is young",
              detail:
                "It has not reached 1.0, and names in the API can still change between releases. It supports React 18 and 19, and other frameworks only through the headless core.",
            },
          ]}
        />
      </Section>

      <Section id="choose">
        <SectionHeading align="left" title="Which one to pick" />
        <DefinitionRows
          rows={[
            {
              title: "pretable",
              detail:
                "Your rows hold long text that changes while people read it, and the writes come from agents, streams or a server you do not fully trust.",
            },
            {
              title: "TanStack Table",
              detail:
                "You want to own every element, you have time to build the controls, and sort and filter speed matters most.",
            },
            {
              title: "MUI X Data Grid",
              detail:
                "Your app is already built with Material UI and you want a table that belongs to it.",
            },
            {
              title: "AG Grid",
              detail:
                "Your team already knows it, or your rows are one line tall. It was the slowest in our test, where the rows wrapped.",
            },
          ]}
        />
      </Section>

      <Section id="also">
        <SectionHeading
          align="left"
          lede="We have not checked these in the other grids, so they are not in the table."
          title="Also in pretable"
        />
        <FactsList items={ONLY_CHECKED_HERE} />
      </Section>

      <CtaSection
        lede="Bring your own rows. That is a better test than ours."
        title="Try it on your data"
      />
    </main>
  );
}
