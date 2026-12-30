import { LEDE, TAGLINE } from "../../../lib/positioning";
import { CopyPromptButton } from "../CopyPromptButton";
import { HeroGrid } from "../HeroGrid";
import { ControlStateProvider } from "../heroGrid/controlState";
import { Button, CopyCommand, Section } from "../ui";
import { AGENT_PROMPT, INSTALL_COMMAND } from "./agent-prompt";

export function Hero() {
  return (
    <Section aria-labelledby="hero-title" className="md:pt-16">
      <div className="text-center">
        <h1 className="text-h1 text-balance" id="hero-title">
          {TAGLINE}
        </h1>
        <p className="mx-auto mt-5 max-w-[46ch] text-lede text-balance text-muted">
          {LEDE}
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-x-4 gap-y-3">
          <Button href="/docs/getting-started" size="lg">
            Get started
          </Button>
          <CopyCommand
            // Too long for one line on the narrowest phones, where it wraps.
            className="max-[374px]:h-auto max-[374px]:rounded-code max-[374px]:text-left max-[374px]:[&_code]:py-2.5 max-[374px]:[&_code]:whitespace-normal"
            command={INSTALL_COMMAND}
          />
          <CopyPromptButton prompt={AGENT_PROMPT} />
        </div>
      </div>
      <div className="mt-heading-gap">
        <ControlStateProvider>
          <HeroGrid />
        </ControlStateProvider>
      </div>
    </Section>
  );
}
