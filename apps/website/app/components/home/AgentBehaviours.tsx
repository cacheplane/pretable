import type { ReactNode } from "react";

import { AgentNotesGrid, AgentTasksGrid } from "../showcase/AgentGrids";
import { ColumnLayoutGrid } from "../showcase/ColumnLayoutGrid";
import { RejectedWritesGrid } from "../showcase/RejectedWritesGrid";
import { ScaleGrid } from "../showcase/ScaleGrid";
import { Card, cx, Section, SectionHeading, TextLink } from "../ui";

interface Behaviour {
  id: string;
  title: string;
  body: string;
  link: { href: string; label: string };
  demo: ReactNode;
}

const BEHAVIOURS: readonly Behaviour[] = [
  {
    id: "streaming",
    title: "They send rows while you read",
    body: "New rows land and existing cells change in place. Your selection and focus stay on the same cells while it happens.",
    link: { href: "/docs/streaming", label: "Read about streaming" },
    demo: <AgentTasksGrid />,
  },
  {
    id: "wrapped-text",
    title: "They write paragraphs into cells",
    body: "Each row grows with its text, word by word. Heights are worked out from the text itself, then checked against the drawn row.",
    link: {
      href: "/docs/streaming/partial-streams",
      label: "Read about partial streams",
    },
    demo: <AgentNotesGrid />,
  },
  {
    id: "rejected-writes",
    title: "They get things wrong",
    body: "A page of rows with a duplicate id is refused, and the grid keeps the last good one. Your code gets the reason and decides what to do next.",
    link: {
      href: "/docs/grid/pretable-surface#rejected-writes",
      label: "Read about rejected writes",
    },
    demo: <RejectedWritesGrid />,
  },
  {
    id: "scale",
    title: "They return more than fits",
    body: "This table is 2,500 rows by 500 columns. Only the cells near the viewport are in the page, and the count under the grid is live.",
    link: {
      href: "/docs/getting-started/concepts",
      label: "Read the concepts",
    },
    demo: <ScaleGrid />,
  },
  {
    id: "column-layout",
    title: "They pick the wrong column order",
    body: "Drag a header to move a column, or its edge to resize it. Pinned columns stay in view while the rest scroll.",
    link: {
      href: "/docs/grid/column-layout",
      label: "Read about column layout",
    },
    demo: <ColumnLayoutGrid />,
  },
];

/** Text beside a live grid, sides alternating from 1024px, stacked below. */
export function AgentBehaviours() {
  return (
    <Section aria-labelledby="behaviours-title">
      <SectionHeading
        id="behaviours-title"
        lede="Five habits, each with a grid you can use right here."
        size="home"
        title="What agents do to a table"
      />
      <div className="grid gap-card-gap">
        {BEHAVIOURS.map(({ id, title, body, link, demo }, index) => (
          <Card
            as="article"
            className="grid items-center gap-6 md:gap-8 lg:grid-cols-12 lg:gap-12"
            id={id}
            key={id}
          >
            <div
              className={cx(
                // The padding stands in for the row under the grid, so the text
                // centres on the grid itself.
                "min-w-0 lg:col-span-5",
                id === "rejected-writes" ? "lg:pb-26" : "lg:pb-14",
                index % 2 === 1 && "lg:order-2",
              )}
            >
              <h3 className="text-h3 text-balance">{title}</h3>
              <p className="mt-4 max-w-[46ch] text-pretty text-secondary">
                {body}
              </p>
              <TextLink className="mt-3" href={link.href}>
                {link.label}
              </TextLink>
            </div>
            <div className="min-w-0 lg:col-span-7">{demo}</div>
          </Card>
        ))}
      </div>
    </Section>
  );
}
