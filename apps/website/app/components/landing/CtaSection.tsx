import type { ReactNode } from "react";

import { INSTALL_COMMAND } from "../home/agent-prompt";
import { Button, CopyCommand, Section, SectionHeading } from "../ui";

/** The close of a landing page: a heading, a sentence and the way in. */
export function CtaSection({
  title,
  lede,
}: {
  title: string;
  lede: ReactNode;
}) {
  return (
    <Section>
      <SectionHeading className="mb-10" lede={lede} title={title} />
      <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-3">
        <Button href="/docs/getting-started" size="lg">
          Get started
        </Button>
        <CopyCommand command={INSTALL_COMMAND} />
      </div>
    </Section>
  );
}
