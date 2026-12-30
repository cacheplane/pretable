import Demo from "../../../content/examples/first-grid/demo";
import { loadExample } from "../../../lib/docs/examples/registry";
import { CodeBlock } from "../CodeBlock";
import { MountInView } from "../showcase/MountInView";
import { DemoStage, Panel, Section, SectionHeading, TextLink } from "../ui";

const EXAMPLE = "first-grid";
const SHOWN = "demo.tsx";

/** Source and result are the same registered docs example, so they agree. */
export async function InYourCodebase() {
  const { files } = await loadExample(EXAMPLE);
  const source = files.find(({ path }) => path === SHOWN)?.source;
  if (!source) throw new Error(`${EXAMPLE} no longer lists ${SHOWN}`);
  return (
    <Section aria-labelledby="codebase-title">
      <SectionHeading
        id="codebase-title"
        lede="Rows, columns and a stable id. This is the whole component."
        size="home"
        title="In your codebase"
      />
      <div className="grid gap-card-gap lg:grid-cols-2">
        <CodeBlock code={source} filename={SHOWN} />
        <Panel className="flex flex-col">
          {/* Pretable's own default height, plus the stage's border. */}
          <DemoStage height={{ base: 322 }}>
            <MountInView>
              <Demo />
            </MountInView>
          </DemoStage>
          <div className="flex flex-1 flex-wrap items-center justify-between gap-x-4 px-3 pt-2 md:px-4">
            <p className="text-caption text-muted">That code, running.</p>
            <TextLink href="/docs/getting-started">
              Build your first grid
            </TextLink>
          </div>
        </Panel>
      </div>
    </Section>
  );
}
