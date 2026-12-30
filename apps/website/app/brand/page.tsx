import type { Metadata } from "next";

import { AA_TEXT, contrastRatio } from "../../lib/brand/contrast";
import { type ColorToken, readColorTokens } from "../../lib/brand/tokens";
import { LEDE, TAGLINE } from "../../lib/positioning";
import { BRAND_PAGE_DESCRIPTOR } from "../../lib/seo/landing";
import { resolvePageMetadata } from "../../lib/seo/page";
import { DefinitionRows } from "../components/landing/DefinitionRows";
import { LandingHero } from "../components/landing/LandingHero";
import {
  Arrow,
  Button,
  Card,
  CopyCommand,
  cx,
  FactsList,
  FAQ,
  Logo,
  Panel,
  Section,
  SectionHeading,
  TextLink,
} from "../components/ui";
import { SampleGrid } from "./SampleGrid";

export const metadata: Metadata = resolvePageMetadata(BRAND_PAGE_DESCRIPTOR);

const COLOR_ROLES: Record<ColorToken, { utility: string; role: string }> = {
  page: { utility: "bg-page", role: "Page and demo stages" },
  surface: { utility: "bg-surface", role: "Cards, panels, secondary buttons" },
  "surface-hover": { utility: "bg-surface-hover", role: "Hovered surfaces" },
  ink: { utility: "text-ink, bg-ink", role: "Text, headings, primary buttons" },
  "ink-hover": { utility: "bg-ink-hover", role: "Hovered primary buttons" },
  "text-secondary": { utility: "text-secondary", role: "Longer body text" },
  "text-muted": { utility: "text-muted", role: "Ledes, captions, idle links" },
  rule: { utility: "border-rule", role: "Hairlines" },
  "rule-strong": {
    utility: "border-rule-strong",
    role: "Field and outline button borders",
  },
  accent: { utility: "bg-accent", role: "Fills only: the dot, small signals" },
  "accent-strong": {
    utility: "text-accent-strong",
    role: "Links and the focus ring",
  },
  "accent-strong-hover": {
    utility: "text-accent-strong-hover",
    role: "Hovered links",
  },
  "accent-tint": {
    utility: "bg-accent-tint",
    role: "Current item, one band per page",
  },
  "accent-tint-border": {
    utility: "border-accent-tint-border",
    role: "Hairlines on the tint",
  },
  selection: { utility: "bg-selection", role: "Selected text" },
  "code-bg": { utility: "bg-code-bg", role: "Code panels" },
  "code-fg": { utility: "text-code-fg", role: "Code text" },
  ok: { utility: "text-ok", role: "Success" },
  warn: { utility: "text-warn", role: "Caution" },
  danger: { utility: "text-danger", role: "Errors" },
};

const TYPE_SCALE = [
  {
    utility: "text-h1",
    spec: "42 to 64px, 30 to 40 on phones",
    sample: TAGLINE,
  },
  {
    utility: "text-h2-home",
    spec: "36 to 56px, 26 to 34 on phones",
    sample: "Home section title",
  },
  {
    utility: "text-h2",
    spec: "30 to 40px, 26 to 34 on phones",
    sample: "Section title",
  },
  { utility: "text-h3", spec: "28px, 22 on phones", sample: "Card headline" },
  { utility: "text-card-title", spec: "22px", sample: "Small card title" },
  { utility: "text-lede", spec: "19px, 17 on phones", sample: LEDE },
  {
    utility: "text-body",
    spec: "16px",
    sample: "Body text, in Hanken Grotesk at a 1.6 line height.",
  },
  { utility: "text-ui", spec: "15px", sample: "Links and interface labels" },
  { utility: "text-caption", spec: "14px", sample: "Captions and table text" },
  {
    utility: "text-code font-mono",
    spec: "13.5px, JetBrains Mono, code only",
    sample: 'import { Pretable } from "@pretable/react";',
  },
] as const;

const RADII = [
  { utility: "rounded-card", px: 28, use: "Cards and panels" },
  { utility: "rounded-docs-card", px: 20, use: "Docs cards, callouts" },
  { utility: "rounded-code", px: 16, use: "Code, FAQ rows, stages" },
  { utility: "rounded-menu", px: 12, use: "Menus" },
  { utility: "rounded-input", px: 8, use: "Fields" },
  { utility: "rounded-pill", px: 999, use: "Buttons, pills" },
] as const;

const SPACING = [
  { name: "Container", phone: "full", tablet: "full", desktop: "1180px" },
  { name: "Wide container", phone: "full", tablet: "full", desktop: "1320px" },
  { name: "Gutter", phone: "16px", tablet: "24px", desktop: "32px" },
  { name: "Section space", phone: "64px", tablet: "96px", desktop: "96px" },
  {
    name: "Heading to content",
    phone: "48px",
    tablet: "48px",
    desktop: "48px",
  },
  { name: "Card gap", phone: "16px", tablet: "16px", desktop: "16px" },
  { name: "Card padding", phone: "24px", tablet: "32px", desktop: "48px" },
] as const;

const BUTTON_VARIANTS = ["primary", "secondary", "outline", "ghost"] as const;

export default function BrandPage() {
  const colors = readColorTokens();

  return (
    <main>
      <LandingHero
        lede="The wordmark, colors, type and parts this site is built from. Color values on this page are read from the stylesheet."
        title="How pretable looks"
      />

      <Section>
        <SectionHeading
          align="left"
          lede="An orange dot, then the name in lowercase Hanken Grotesk at weight 600."
          title="Wordmark"
        />
        <div className="grid gap-card-gap md:grid-cols-2">
          <Card className="flex min-h-56 items-center justify-center">
            <Logo className="max-md:text-[40px]!" size={48} />
          </Card>
          <div className="flex min-h-56 items-center justify-center rounded-card bg-ink p-card-pad text-page">
            <Logo className="max-md:text-[40px]!" size={48} />
          </div>
        </div>
        <p className="mt-6 max-w-[60ch] text-body text-secondary">
          Leave the width of the dot clear on every side. Keep the wordmark at
          16px or larger. The name is always lowercase, and only the dot is
          orange.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-rule pt-6">
          <img
            alt="The mark, an orange dot on an ink square"
            height={48}
            src="/brand/pretable-mark.svg"
            width={48}
          />
          <p className="mr-auto max-w-[40ch] text-secondary">
            The mark stands in for the name in square places such as app icons.
          </p>
          <div className="flex flex-wrap gap-x-6">
            {(["wordmark", "mark"] as const).map((name) => (
              <a
                className="inline-flex min-h-11 items-center rounded-input text-ui font-semibold text-accent-strong underline decoration-1 underline-offset-[3px] hover:text-accent-strong-hover"
                download
                href={`/brand/pretable-${name}.svg`}
                key={name}
              >
                Download the {name} (SVG)
              </a>
            ))}
          </div>
        </div>
      </Section>

      <Section>
        <SectionHeading
          align="left"
          lede={`Neutrals do the work and one orange marks things. Text pairs meet ${AA_TEXT} to 1.`}
          title="Color"
        />
        <ul className="grid gap-x-8 sm:grid-cols-2">
          {Object.entries(colors).map(([name, value]) => {
            const { role, utility } = COLOR_ROLES[name as ColorToken];
            return (
              <li
                className="flex min-w-0 items-center gap-3 border-t border-rule py-4"
                key={name}
              >
                <span
                  className="size-14 shrink-0 rounded-menu border border-rule"
                  style={{ background: `var(--pt-${name})` }}
                />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{role}</p>
                  <p className="text-caption text-muted">
                    <code className="font-mono text-code wrap-anywhere">
                      --pt-{name}
                      <br />
                      {utility}
                    </code>
                  </p>
                </div>
                <p className="shrink-0 text-right text-caption text-muted">
                  <code className="font-mono text-ink">{value}</code>
                  <br />
                  {contrastRatio(value, colors.page).toFixed(1)} on white
                </p>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section>
        <SectionHeading
          align="left"
          lede="Hanken Grotesk for all text. JetBrains Mono for code and nothing else."
          title="Type"
        />
        <dl className="border-b border-rule">
          {TYPE_SCALE.map(({ utility, spec, sample }) => (
            <div
              className="grid gap-x-8 gap-y-2 border-t border-rule py-6 lg:grid-cols-[1fr_3fr]"
              key={utility}
            >
              <dt className="text-caption text-muted">
                <code className="font-mono text-ink">
                  {utility.split(" ")[0]}
                </code>
                <br />
                {spec}
              </dt>
              <dd className={cx("min-w-0 wrap-anywhere", utility)}>{sample}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section>
        <SectionHeading
          align="left"
          lede="One set of widths, gaps and corners on every page."
          title="Geometry"
        />
        <ul className="grid grid-cols-2 gap-card-gap md:grid-cols-3">
          {RADII.map(({ utility, px, use }) => (
            <li key={utility}>
              <div
                className={cx("h-24 border border-rule bg-surface", utility)}
              />
              <p className="mt-3 font-semibold">{use}</p>
              <p className="flex flex-wrap gap-x-2 text-caption text-muted">
                <code className="font-mono wrap-anywhere">{utility}</code>
                {px}px
              </p>
            </li>
          ))}
        </ul>
        <table className="mt-12 w-full border-b border-rule text-left text-caption md:text-ui">
          <thead>
            <tr className="text-muted">
              <th className="py-3 pr-3 font-medium" scope="col">
                Space
              </th>
              <th className="py-3 pr-3 font-medium" scope="col">
                Phone
              </th>
              <th className="py-3 pr-3 font-medium" scope="col">
                768px
              </th>
              <th className="py-3 font-medium" scope="col">
                1024px
              </th>
            </tr>
          </thead>
          <tbody>
            {SPACING.map(({ name, phone, tablet, desktop }) => (
              <tr className="border-t border-rule" key={name}>
                <th className="py-3 pr-3 font-semibold" scope="row">
                  {name}
                </th>
                <td className="py-3 pr-3">{phone}</td>
                <td className="py-3 pr-3">{tablet}</td>
                <td className="py-3">{desktop}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section>
        <SectionHeading
          align="left"
          lede="Primary buttons are ink. Standalone links carry a chevron, and links in a sentence are underlined."
          title="Actions"
        />
        <DefinitionRows
          rows={(["lg", "md"] as const).map((size) => ({
            title: size === "lg" ? "Large, 44px" : "Medium, 36px",
            detail: (
              <div className="flex flex-wrap gap-2">
                {BUTTON_VARIANTS.map((variant) => (
                  <Button key={variant} size={size} variant={variant}>
                    {variant[0].toUpperCase() + variant.slice(1)}
                  </Button>
                ))}
                <Button disabled size={size}>
                  Disabled
                </Button>
              </div>
            ),
          }))}
        />
        <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
          <CopyCommand command="npm install @pretable/react" />
          <TextLink href="/docs/getting-started">Read the docs</TextLink>
          <p>
            Or follow <a href="/bench">an inline link</a>.
          </p>
        </div>
      </Section>

      <Section>
        <SectionHeading
          align="left"
          lede="A heading, then the cards. The arrow joins steps that happen in order."
          title="Cards"
        />
        <div className="grid items-center gap-card-gap md:grid-cols-[1fr_auto_1fr]">
          <Card>
            <h3 className="text-h3">Text</h3>
            <p className="mt-3 text-pretty text-secondary">
              Cards are a surface color with 28px corners. They have no border.
            </p>
          </Card>
          <Arrow className="mx-auto hidden text-muted md:block" size={24} />
          <Arrow
            className="mx-auto text-muted md:hidden"
            direction="down"
            size={24}
          />
          <Card>
            <h3 className="text-h3">Layout</h3>
            <p className="mt-3 text-pretty text-secondary">
              Padding is 48px on desktop, 32px on tablets and 24px on phones.
            </p>
          </Card>
        </div>
      </Section>

      <Section>
        <SectionHeading
          align="left"
          lede="A surface panel holds a white stage of fixed height, so a grid that loads late moves nothing."
          title="Demo stage"
        />
        <Panel
          toolbar={
            <>
              <p className="mr-auto text-caption text-muted">
                Three sample agent runs
              </p>
              <Button size="md" variant="outline">
                Toolbar button
              </Button>
            </>
          }
        >
          <SampleGrid />
        </Panel>
      </Section>

      <Section tint>
        <SectionHeading
          align="left"
          lede="A page gets one tinted band at most. Text on it stays ink, and links stay the darker orange."
          title="The accent band"
        />
        <ul className="grid gap-x-8 gap-y-6 md:grid-cols-3">
          {[
            ["Hairlines", "Rules on the tint use its own border color."],
            ["Text", "Ink for titles, the secondary gray for detail."],
            ["Radius", "28px, the same as cards and panels."],
          ].map(([title, detail]) => (
            <li
              className="border-t border-accent-tint-border pt-3.5"
              key={title}
            >
              <p className="font-semibold">{title}</p>
              <p className="mt-1 text-ui text-pretty text-secondary">
                {detail}
              </p>
            </li>
          ))}
        </ul>
      </Section>

      <Section>
        <SectionHeading
          align="left"
          lede="Facts are hairline rows. They replace feature cards with icons."
          title="Facts"
        />
        <FactsList
          items={[
            {
              title: "Linked title",
              detail: "The title links to the page that explains it.",
              href: "/docs/grid/sorting",
            },
            {
              title: "Plain title",
              detail: "Without a link, the title is bold text.",
            },
            {
              title: "Header",
              detail: "64px, white, fixed, with one hairline below it.",
            },
            {
              title: "Current page",
              detail: "The accent tint, with ink text at weight 600.",
            },
            {
              title: "Small screens",
              detail: "Below 1024px the links move into a full-screen dialog.",
            },
            {
              title: "Footer",
              detail: "The ridgeline, four link columns, then the credits.",
            },
          ]}
        />
      </Section>

      <Section>
        <SectionHeading align="left" title="Questions" />
        <FAQ
          className="max-w-[820px]"
          items={[
            {
              question: "Can I use the wordmark?",
              answer:
                "Yes, to refer to pretable. Do not redraw it, recolor it or place it so that it suggests an endorsement.",
            },
            {
              question: "Do the grid themes use these colors?",
              answer: (
                <>
                  No. The grid ships its own neutral theme. See{" "}
                  <a href="/docs/theming">theming</a>.
                </>
              ),
            },
          ]}
        />
      </Section>
    </main>
  );
}
