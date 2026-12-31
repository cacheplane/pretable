import type { Metadata } from "next";

import { JsonLd } from "../../lib/seo/JsonLd";
import { STREAMING_PAGE_DESCRIPTOR } from "../../lib/seo/landing";
import { buildPageSchema, resolvePageMetadata } from "../../lib/seo/page";
import { CodeSplit } from "../components/landing/CodePanel";
import { CtaSection } from "../components/landing/CtaSection";
import { loadSample } from "../components/landing/highlight";
import { LandingHero } from "../components/landing/LandingHero";
import { StreamingDemo } from "../components/landing/StreamingDemo";
import {
  Button,
  Card,
  FactsList,
  Section,
  SectionHeading,
  TextLink,
} from "../components/ui";

export const metadata: Metadata = resolvePageMetadata(
  STREAMING_PAGE_DESCRIPTOR,
);

export default async function StreamingPage() {
  const sample = await loadSample("FindingsGrid.tsx");

  return (
    <main>
      <JsonLd data={buildPageSchema(STREAMING_PAGE_DESCRIPTOR)} />
      <LandingHero
        actions={
          <>
            <Button href="/docs/streaming" size="lg">
              Read the streaming docs
            </Button>
            <TextLink href="/docs/streaming/api-reference">
              API reference
            </TextLink>
          </>
        }
        lede="Rows arrive, text grows and numbers tick. The cell you selected stays selected, and the stream adapter batches updates to one per frame."
        title="Stream rows and text into a React grid"
      >
        <StreamingDemo />
      </LandingHero>

      <Section>
        <SectionHeading
          align="left"
          lede="The adapter reads any async iterable: a model, a fetch body or your own generator."
          title="Two shapes of stream"
        />
        <div className="grid gap-card-gap md:grid-cols-2">
          <Card>
            <h3 className="text-h3">Rows arrive</h3>
            <p className="mt-3 text-pretty text-secondary">
              Each value is a whole row, and{" "}
              <code className="font-mono text-code text-ink wrap-anywhere">
                connectElementStream
              </code>{" "}
              adds it. Use it for search results, log lines and finished
              messages.
            </p>
            <div className="mt-4">
              <TextLink href="/docs/streaming/element-streams">
                Element streams
              </TextLink>
            </div>
          </Card>
          <Card>
            <h3 className="text-h3">One row grows</h3>
            <p className="mt-3 text-pretty text-secondary">
              Each value is a patch to one row, and{" "}
              <code className="font-mono text-code text-ink wrap-anywhere">
                connectPartialStream
              </code>{" "}
              applies it. Use it for an answer that is still being written.
            </p>
            <div className="mt-4">
              <TextLink href="/docs/streaming/partial-streams">
                Partial streams
              </TextLink>
            </div>
          </Card>
        </div>
      </Section>

      <Section>
        <CodeSplit html={sample} title="FindingsGrid.tsx">
          <h2 className="text-h2">From JSON text to rows</h2>
          <p className="mt-4 text-lede text-pretty text-muted">
            The model sends pieces of a JSON array. The parser hands over each
            object as it closes, and the row is on screen before the array ends.
          </p>
          <ul className="mt-8">
            {[
              "The row model holds the data. The grid subscribes to it.",
              "Disposing the connection stops the stream when the grid unmounts.",
              "The done promise rejects if the source fails or the JSON is broken.",
            ].map((point) => (
              <li
                className="border-t border-rule py-3.5 text-secondary"
                key={point}
              >
                {point}
              </li>
            ))}
          </ul>
          <TextLink href="/docs/streaming/parsers">Parsers</TextLink>
        </CodeSplit>
      </Section>

      <Section>
        <SectionHeading
          align="left"
          lede="A stream should change the data and leave the person alone."
          title="What holds still"
        />
        <FactsList
          items={[
            {
              title: "Selection",
              detail:
                "Ranges point at row and column ids, so they survive new rows, a sort or a filter.",
              href: "/docs/grid/selection",
            },
            {
              title: "Keyboard focus",
              detail:
                "The focused cell is held by id too. Arrow keys carry on from the same place.",
              href: "/docs/grid/keyboard",
            },
            {
              title: "Frame rate",
              detail:
                "Events queue up and go in as one transaction per animation frame, however many arrive.",
              href: "/docs/streaming",
            },
            {
              title: "Sorting and filtering",
              detail:
                "The query stays on while rows arrive. New rows are placed where the sort puts them.",
              href: "/docs/grid/sorting",
            },
            {
              title: "Your types",
              detail:
                "Parsers and connectors are generic over your row, so a patch with the wrong field fails to compile.",
              href: "/docs/streaming/api-reference",
            },
            {
              title: "Plain React state",
              detail:
                "For slower updates, skip the adapter. Pass new rows as a prop and the grid works out the change.",
              href: "/docs/grid/pretable-surface",
            },
          ]}
        />
      </Section>

      <Section>
        <div className="grid gap-12 lg:grid-cols-2 lg:gap-16">
          <h2 className="max-w-[18ch] text-h2">How much it can take</h2>
          <div className="max-w-[60ch] space-y-4 text-secondary">
            <p>
              In May 2026 we sent 1,000 and then 25,000 cell updates a second to
              a 3,000-row table, for three seconds each time. Over both rates
              together, pretable and AG Grid Community 33 each held 9.2&nbsp;ms
              frames at the 95th percentile with no long tasks. AG Grid had no
              frames over budget and pretable had one in a typical run, so we
              claim no lead on raw speed.
            </p>
            <p>
              What pretable adds is the path from a stream to the grid: the
              parsers, the batching and a row model that accepts patches by id.
            </p>
            <TextLink href="/bench#streaming">See the results</TextLink>
          </div>
        </div>
      </Section>

      <CtaSection
        lede={
          <>
            Install the grid, then add{" "}
            <span className="whitespace-nowrap">@pretable/stream-adapter</span>{" "}
            when your rows start to stream.
          </>
        }
        title="Connect your first stream"
      />
    </main>
  );
}
