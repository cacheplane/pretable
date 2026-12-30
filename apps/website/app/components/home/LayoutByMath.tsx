import { Fragment } from "react";

import { Arrow, Card, Section, SectionHeading } from "../ui";

const STEPS = [
  [
    "Text",
    "Text widths come from the browser's canvas. Wrapping is then arithmetic, with no page layout involved.",
  ],
  [
    "Layout",
    "Wrapped lines give every row a height and a position before any of them is drawn.",
  ],
  [
    "Renderer",
    "Only the rows near the viewport are drawn. Each one is measured, and a wrong estimate is corrected.",
  ],
] as const;

export function LayoutByMath() {
  return (
    <Section aria-labelledby="math-title">
      <SectionHeading
        id="math-title"
        lede="Three small steps decide where every row goes."
        size="home"
        title="Layout by math."
      />
      <div className="grid gap-card-gap lg:grid-cols-[1fr_auto_1fr_auto_1fr]">
        {STEPS.map(([title, detail], index) => (
          <Fragment key={title}>
            {index > 0 ? (
              <div className="flex items-center justify-center text-muted">
                <Arrow className="hidden lg:block" size={24} />
                <Arrow className="lg:hidden" direction="down" size={24} />
              </div>
            ) : null}
            <Card className="lg:p-8">
              <h3 className="text-h3">{title}</h3>
              <p className="mt-3 text-pretty text-secondary">{detail}</p>
            </Card>
          </Fragment>
        ))}
      </div>
    </Section>
  );
}
