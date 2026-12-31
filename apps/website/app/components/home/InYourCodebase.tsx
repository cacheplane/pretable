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
        {/* Long lines wrap on a phone, so no code hides past the edge. */}
        <div className="grid min-w-0 *:rounded-card max-md:[&_code]:whitespace-pre-wrap">
          <CodeBlock code={source} filename={SHOWN} />
        </div>
        <Panel className="flex flex-col">
          {/* pretable's own default height, plus the stage's border. */}
          <DemoStage height={{ base: 322 }}>
            <MountInView>
              <Demo />
            </MountInView>
          </DemoStage>
          <div className="flex flex-1 flex-col items-start justify-between gap-2 px-4 pt-4">
            <p className="text-secondary text-pretty">
              That code, running. Its two other files hold three columns and
              five rows.
            </p>
            <TextLink href="/docs/getting-started">
              Build your first grid
            </TextLink>
          </div>
        </Panel>
      </div>
    </Section>
  );
}
