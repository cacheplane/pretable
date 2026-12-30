import { Section, TextLink } from "../ui";

export function ClosingCta() {
  return (
    <Section aria-labelledby="closing-title">
      <div className="text-center">
        <h2 className="text-h2-home text-balance" id="closing-title">
          Give your agent a table
        </h2>
        <p className="mx-auto mt-5 max-w-[46ch] text-lede text-balance text-muted">
          Install two packages and pass in your rows. Add the stream adapter
          when they start to stream.
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-x-6">
          <TextLink href="/docs/getting-started">Get started</TextLink>
          <TextLink href="/docs/grid">Browse the grid docs</TextLink>
          <TextLink href="https://github.com/cacheplane/pretable">
            Read the source
          </TextLink>
        </div>
      </div>
    </Section>
  );
}
