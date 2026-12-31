import { FAQ, type FAQItem, Section, SectionHeading, SmartLink } from "../ui";

const LINK =
  "font-semibold text-accent-strong underline underline-offset-[3px] hover:text-accent-strong-hover";

const ITEMS: readonly FAQItem[] = [
  {
    question: "What does “for agents” mean?",
    answer:
      "Two things. The grid is built for output that streams, wraps and is sometimes wrong. The docs are also published as plain Markdown, so a coding agent can read them and set the grid up.",
  },
  {
    question: "Which React versions work?",
    answer: "React 18 and React 19.",
  },
  {
    question: "Does it work with Next.js and server rendering?",
    answer: (
      <>
        Yes. This site runs on Next.js. The grid is a client component, and the
        server can render its HTML.{" "}
        <SmartLink
          className={LINK}
          href="/docs/grid#knowing-when-a-server-rendered-grid-is-interactive"
        >
          A data attribute
        </SmartLink>{" "}
        tells you when it is ready to use.
      </>
    ),
  },
  {
    question: "Can I draw the grid myself?",
    answer: (
      <>
        Yes. @pretable/core is the same engine without any interface. It sorts,
        filters and groups, and you render the result. Start with{" "}
        <SmartLink className={LINK} href="/docs/headless">
          the headless docs
        </SmartLink>
        .
      </>
    ),
  },
  {
    question: "How is it different from AG Grid or TanStack Table?",
    answer: (
      <>
        TanStack Table gives you table logic and leaves the drawing to you.
        pretable draws the grid too, with keyboard support and themes. In our
        August test it also held steadier scroll times than AG Grid 36 on wrapped
        text, while TanStack Table sorted faster. The numbers are on{" "}
        <SmartLink className={LINK} href="/bench">
          the bench page
        </SmartLink>
        .
      </>
    ),
  },
  {
    question: "What does it cost?",
    answer:
      "Nothing. pretable is open source under the MIT license. It is also before version 1.0, so an update can change the API.",
  },
];

export function HomeFaq() {
  return (
    <Section aria-labelledby="faq-title">
      <SectionHeading id="faq-title" size="home" title="Questions" />
      <FAQ className="mx-auto max-w-[820px]" items={ITEMS} />
    </Section>
  );
}
