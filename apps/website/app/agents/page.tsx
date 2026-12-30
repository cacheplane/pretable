import type { Metadata } from "next";

import { JsonLd } from "../../lib/seo/JsonLd";
import { AGENTS_PAGE_DESCRIPTOR } from "../../lib/seo/landing";
import { buildPageSchema, resolvePageMetadata } from "../../lib/seo/page";
import { AGENT_PROMPT } from "../components/home/agent-prompt";
import { AgentWritesDemo } from "../components/landing/AgentWritesDemo";
import { CodeSplit } from "../components/landing/CodePanel";
import { CopyButton } from "../components/landing/CopyButton";
import { CtaSection } from "../components/landing/CtaSection";
import { DefinitionRows } from "../components/landing/DefinitionRows";
import { loadSample } from "../components/landing/highlight";
import { LandingHero } from "../components/landing/LandingHero";
import { Button, Section, SectionHeading, TextLink } from "../components/ui";

export const metadata: Metadata = resolvePageMetadata(AGENTS_PAGE_DESCRIPTOR);

const READABLE = [
  {
    title: "An index",
    detail: (
      <>
        <a href="/llms.txt">llms.txt</a> lists every docs page and example with
        one line on each. <a href="/llms-full.txt">llms-full.txt</a> is all of
        it in one file.
      </>
    ),
  },
  {
    title: "Markdown for every page",
    detail: (
      <>
        Add .md to any docs address, as in{" "}
        <a href="/docs/streaming.md">/docs/streaming.md</a>. The page itself has
        a button that copies the same text.
      </>
    ),
  },
  {
    title: "Examples an agent can run",
    detail: (
      <>
        Every example has a “Copy for agent” button. It copies all of the
        example’s files together, as on{" "}
        <a href="/docs/grid/editing">the editing page</a>.
      </>
    ),
  },
];

export default async function AgentsPage() {
  const sample = await loadSample("InvoiceGrid.tsx");

  return (
    <main>
      <JsonLd data={buildPageSchema(AGENTS_PAGE_DESCRIPTOR)} />
      <LandingHero
        actions={
          <>
            <Button href="/docs/getting-started" size="lg">
              Get started
            </Button>
            <CopyButton
              label="Copy agent prompt"
              text={AGENT_PROMPT}
              variant="secondary"
            />
          </>
        }
        lede="Agents add rows, rewrite cells and send the odd bad batch. pretable refuses a bad batch whole and keeps the last good rows on screen."
        title="A grid your agents can write to"
      >
        <AgentWritesDemo />
      </LandingHero>

      <Section>
        <SectionHeading
          align="left"
          lede="A table edited by people changes one cell at a time. A table edited by agents changes everywhere at once."
          title="What an agent does to a table"
        />
        <DefinitionRows
          rows={[
            {
              title: "It adds rows while someone is reading",
              detail: (
                <>
                  With the stream adapter, updates are batched to one per
                  animation frame. Selection follows row ids, so the cell a
                  person picked stays picked.{" "}
                  <a href="/streaming">See streaming</a>.
                </>
              ),
            },
            {
              title: "It writes paragraphs into cells",
              detail: (
                <>
                  Wrapped text makes a row taller with every sentence. pretable
                  works out row heights from the text and draws only the rows on
                  screen.
                </>
              ),
            },
            {
              title: "It changes values people already saw",
              detail: (
                <>
                  Your code owns the data, so an agent’s edit arrives as new
                  rows like any other. People’s own edits can be{" "}
                  <a href="/docs/grid/editing">checked before they land</a> and{" "}
                  <a href="/docs/grid/undo-redo">undone after</a>.
                </>
              ),
            },
            {
              title: "It gets some writes wrong",
              detail:
                "Two rows with one id, or a value a column cannot read. pretable refuses that update, keeps the last good rows on screen and tells your code why.",
            },
          ]}
        />
      </Section>

      <Section>
        <CodeSplit html={sample} title="InvoiceGrid.tsx">
          <h2 className="text-h2">A bad write leaves the grid standing</h2>
          <p className="mt-4 text-lede text-pretty text-muted">
            When an update to the rows is invalid, pretable keeps showing the
            last good ones. The grid still scrolls, sorts and selects.
          </p>
          <p className="mt-6 text-secondary">
            <code className="font-mono text-code text-ink wrap-anywhere">
              onRejectedWriteChange
            </code>{" "}
            receives a code and a message. Show them to the reader, or send them
            back to the agent and ask for the batch again.
          </p>
          <p className="mt-4 text-secondary">
            The record clears itself when a valid update arrives. This covers
            rows passed as a prop. On a stream connection a bad update ends the
            connection, and its{" "}
            <code className="font-mono text-code text-ink">done</code> promise
            rejects with the reason.
          </p>
          <div className="mt-4">
            <TextLink href="/docs/grid/pretable-surface#rejected-writes">
              Read about rejected writes
            </TextLink>
          </div>
        </CodeSplit>
      </Section>

      <Section tint>
        <SectionHeading
          align="left"
          lede="The docs are published as plain text next to the pages people read."
          title="Your coding agent can read it too"
        />
        <ul className="grid gap-x-8 gap-y-8 md:grid-cols-3">
          {READABLE.map(({ title, detail }) => (
            <li
              className="border-t border-accent-tint-border pt-3.5"
              key={title}
            >
              <h3 className="font-semibold">{title}</h3>
              <p className="mt-1 text-ui text-pretty text-secondary">
                {detail}
              </p>
            </li>
          ))}
        </ul>
      </Section>

      <Section>
        <div className="grid gap-x-16 lg:grid-cols-[2fr_3fr]">
          <div className="mb-8 lg:mb-0">
            <SectionHeading
              align="left"
              className="mb-0!"
              lede="Paste this into your coding agent. It reads the docs, asks three questions and waits for your approval."
              title="Start with a prompt"
            />
            <div className="mt-6">
              <CopyButton label="Copy agent prompt" text={AGENT_PROMPT} />
            </div>
          </div>
          <pre className="min-w-0 rounded-code bg-surface p-5 font-mono text-code whitespace-pre-wrap text-ink wrap-anywhere md:p-8">
            {AGENT_PROMPT}
          </pre>
        </div>
      </Section>

      <CtaSection
        lede="Two packages, one component, your rows."
        title="Put a grid under your agent"
      />
    </main>
  );
}
