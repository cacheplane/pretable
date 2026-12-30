import { LEDE, TAGLINE } from "../../../lib/positioning";
import { CopyPromptButton } from "../CopyPromptButton";
import { HeroGrid } from "../HeroGrid";
import { ControlStateProvider } from "../heroGrid/controlState";
import { Button, CopyCommand, Section } from "../ui";
import { AGENT_PROMPT, INSTALL_COMMAND } from "./agent-prompt";

export function Hero() {
  return (
    <Section aria-labelledby="hero-title" className="pt-12 md:pt-24">
      <div className="text-center">
        <h1 className="text-h1 text-balance" id="hero-title">
          {TAGLINE}
        </h1>
        <p className="mx-auto mt-6 max-w-[52ch] text-lede text-balance text-muted">
          {LEDE}
        </p>
        <div className="mt-10 flex flex-wrap items-center justify-center gap-x-4 gap-y-3">
          <Button href="/docs/getting-started" size="lg">
            Get started
          </Button>
          <CopyCommand command={INSTALL_COMMAND} />
          <CopyPromptButton prompt={AGENT_PROMPT} />
        </div>
      </div>
      <div className="mt-12 md:mt-16">
        <ControlStateProvider>
          <HeroGrid />
        </ControlStateProvider>
      </div>
    </Section>
  );
}
