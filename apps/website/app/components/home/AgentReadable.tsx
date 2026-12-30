import { CopyPromptButton } from "../CopyPromptButton";
import { Section } from "../ui";
import { AGENT_PROMPT } from "./agent-prompt";

const LINK =
  "relative rounded-input font-semibold whitespace-nowrap text-accent-strong underline underline-offset-[3px] before:absolute before:inset-x-0 before:-inset-y-3 hover:text-accent-strong-hover";

const POINTS = [
  {
    title: "One index for the docs",
    detail: (
      <>
        <a className={LINK} href="/llms.txt">
          llms.txt
        </a>{" "}
        lists every page and example.{" "}
        <a className={LINK} href="/llms-full.txt">
          llms-full.txt
        </a>{" "}
        holds the full text.
      </>
    ),
  },
  {
    title: "Every page as Markdown",
    detail:
      "Add .md to any docs address, or use the Copy as Markdown button at the top of the page.",
  },
  {
    title: "Every example, ready to paste",
    detail:
      "Copy for agent puts all of an example’s files on your clipboard, with a link back to the source.",
  },
] as const;

/** The page's one tint band. */
export function AgentReadable() {
  return (
    <Section aria-labelledby="readable-title" tint>
      <div className="grid gap-10 lg:grid-cols-2 lg:items-center lg:gap-16">
        <div>
          <h2 className="text-h2-home text-balance" id="readable-title">
            Agents can read it too.
          </h2>
          <p className="mt-5 max-w-[36ch] text-lede text-pretty text-secondary">
            Paste one prompt into your coding agent. It reads the docs, asks
            three questions and plans the setup with you.
          </p>
          <div className="mt-8">
            <CopyPromptButton
              label="Copy the setup prompt"
              prompt={AGENT_PROMPT}
              variant="button"
            />
          </div>
        </div>
        <ul className="grid gap-6">
          {POINTS.map(({ title, detail }) => (
            <li
              className="border-t border-accent-tint-border pt-6 first:border-0 first:pt-0"
              key={title}
            >
              <h3 className="text-card-title">{title}</h3>
              <p className="mt-2 text-pretty text-secondary">{detail}</p>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}
