# pretable.ai redesign: master plan and design

Status: in progress. Owner calls are marked **[call]**; they were made by the
implementing agent from research, not confirmed by Brian, and are open to
correction at PR review.

## Intent

pretable.ai joins the family of library sites built by Brian Love
(LiveLoveApp, published on GitHub as cacheplane): threadplane.ai, b4.run,
hashbrown.dev. The family shares the LiveLoveApp (LLA) visual identity:
white pages, neutral surfaces, hairlines, Hanken Grotesk, pill buttons, no
decoration. Each product keeps its own accent and positioning.
threadplane.ai is the fidelity reference.

pretable's new positioning is **"The data grid for agents"**.

## Goals

1. One coherent identity across home, landing pages, docs and API reference.
2. Written brand and design rules in this repo, enforced by a test where possible.
3. threadplane-level polish: one geometry, aligned edges, consistent
   padding and gaps, verified by screenshot and measurement at five viewports.
4. Every page works at 320px through 1920px with no horizontal overflow and
   44px touch targets.
5. All required CI checks stay green.

## Non-goals

- No change to the published grid packages or the shipped grid theme
  (`packages/ui/themes/pretable.css`, `packages/ui/tokens.css`). No changeset.
- No dark mode. The family is light only.
- No generated API reference. The hand-written MDX tables stay; they are
  pinned to the `.api.md` reports by `docs-api-surface.test.ts`.
- No docs content rewrite beyond fixing known defects and banned patterns
  in visible chrome. Docs routes, slugs and headings do not move.
- No blog.

## Anti-goals

- Performance or adoption claims the repo cannot support. "Fastest" goes.
  Every number links to `/bench` or is cut.
- Presenting third-party logos as customers. The unused `public/brand-logos/`
  is deleted.
- Copying threadplane's aviation language, navy, or its departures from the
  LLA rules (uppercase eyebrows, numbered steps, dot grids, a third font).

## Approaches considered

1. **Reskin in place.** Swap tokens and fonts, keep the full-viewport grid
   with the marketing copy in a slide-up drawer. Cheapest and keeps most
   tests, but the page would still look and behave nothing like the family,
   and the h1 would stay hidden in a drawer.
2. **Rebuild the home page as a conventional scrolling page, restyle
   everything else on shared primitives.** Matches threadplane, puts the
   tagline first with the live grid right under it, reuses the existing live
   demos. Costs a rewrite of the home tests. **Chosen [call].**
3. **Port threadplane's token package and `data-ui` primitive system
   wholesale.** Highest structural parity, but imports a second repo's build
   machinery and drift into a site that already works on Tailwind v4.

## Brand system

### Colour (site tokens live in `apps/website/app/styles/tokens.css`) [call]

The site stops importing `@pretable/ui/tokens.css`. The app defines its own
tokens. Existing `--pt-*` names that site code and three docs examples
(`remote-grouped`, `remote-live`, `selection-statistics`) read keep working
with new values; do not reuse the private names in `packages/ui/grid.css`
(`--pt-line`, `--pt-edge`, `--pt-leaf`, `--pt-pad`, `--pt-gutter`,
`--pt-label`, `--pt-number`, `--pt-find-*`).

| Role                | Value                             | Notes                                                        |
| ------------------- | --------------------------------- | ------------------------------------------------------------ |
| page                | `#ffffff`                         |                                                              |
| surface             | `#f7f7f8`                         | panels, cards, secondary buttons, inline code, sidebar       |
| surface hover       | `#ececee`                         |                                                              |
| ink                 | `#0d0d0d`                         | text, headings, primary buttons                              |
| ink hover           | `#2a2a2a`                         | primary button hover                                         |
| text secondary      | `#464646`                         |                                                              |
| muted               | `#5d5d5d`                         | 6.6:1 on white                                               |
| rule                | `#e8e8e8`                         | hairlines                                                    |
| rule strong         | `#c8ced8`                         | field borders, secondary button outline                      |
| accent              | `#ea580c`                         | **fills only**: logo dot, small signals, selected markers    |
| accent strong       | `#c2410c`                         | links, focus ring; 5.2:1 on white                            |
| accent strong hover | `#9a3412`                         |                                                              |
| accent tint         | `#fff2ea`                         | active nav/sidebar/TOC/tab states, one feature band per page |
| accent tint border  | `#f3d3c2`                         |                                                              |
| selection           | `#ffe1cf`                         |                                                              |
| code bg / fg        | `#0d0d0d` / `#ececec`             |                                                              |
| ok / warn / danger  | `#1b7f3b` / `#8a5a00` / `#962e1f` | callouts, form errors                                        |

Rules:

- Orange `#ea580c` is never text or an icon on a light background (3.6:1).
- Primary buttons are ink with white text. Never orange.
- Tints are tokens. No hardcoded cream or orange variants.
- Every text pair meets WCAG AA; computed in the design-rules test where practical.

### Type

Hanken Grotesk (all text) and JetBrains Mono (code only), self-hosted via
fontsource so builds and the OG generator need no network **[call]**.
Fraunces and Inter are removed.

| Style      | Size / line / tracking / weight                                                          |
| ---------- | ---------------------------------------------------------------------------------------- |
| h1         | `clamp(42px, 5vw, 64px)` / 1.04 / -0.035em / 600                                         |
| home h2    | `clamp(36px, 4.5vw, 56px)` / 1.05 / -0.035em / 600                                       |
| h2         | `clamp(30px, 3vw, 40px)` / 1.15 / -0.025em / 600                                         |
| h3         | 28px / 1.25 / 600, 22px on phones (card titles are 22px)                                 |
| lede       | 19px / 1.55, muted                                                                       |
| body       | 16px / 1.6                                                                               |
| caption    | 14px / 1.5                                                                               |
| docs prose | 16px / 1.75; h1 44px/1.08 (36 on phones); h2 30/1.2 margin 48/20; h3 22/1.3 margin 32/16 |
| code       | 13.5px / 1.7                                                                             |

Headings use `text-wrap: balance`, sentence case. Phones: h1
`clamp(30px, 8.2vw, 40px)`, both h2 sizes `clamp(26px, 7.2vw, 34px)`, h3 22px,
lede 17px.

### Geometry (one system everywhere)

- Container 1180px; wide 1320px. Gutters 16 / 24 (>=768) / 32 (>=1024).
- Marketing section spacing 96px (64 on phones); adjacent sections collapse
  the top padding. Heading to content 48px. Card gap 16px. Card padding 48px
  (32 at 768 to 1023, 24 on phones).
- Radius: marketing cards and panels 28; docs cards and callouts 20; code,
  FAQ rows and screenshots 16; menus 12; inputs 8; buttons and pills 999.
- Spacing on a 4px scale. Breakpoints 768 and 1024 (Tailwind `md`, `lg`).
- No shadows, gradients, glows, blur, or background motifs. Depth is a
  surface colour or a hairline.
- Header 64px, fixed, opaque white, 1px bottom rule; 48px on phone docs
  routes. One CSS variable (`--header-h`) drives every dependent offset
  (docs sticky asides, TOC rootMargin, hero height).

### Rules (written to `docs/brand/design-rules.md`, test-enforced)

1. No eyebrows, kickers, or numbered labels above headings.
2. No stat-tile rows. Numbers live in sentences or table rows.
3. No identical icon-topped cards or icon-in-rounded-square tiles.
4. No dark CTA card. A CTA is a heading and a sentence with links.
5. No gradients, glows, coloured shadows, glass.
6. No uppercase or letter-spaced labels.
7. One accent, used as specified above.
8. Copy: no em-dashes, no "not X, but Y" cadence, specific nouns, short
   declaratives. Voice is plain "we" or impersonal, not first person
   singular **[call]**. Banned words: unlock, empower, cutting-edge,
   seamless, leverage, revolutionize, next-gen, AI-powered, supercharge.
9. Motion: at most one moving element per view besides a live grid; no
   scroll fade-ups (`ScrollReveal` is removed); full reduced-motion state.
10. Real product over illustration: live grids, real code.
11. Hanken Grotesk and JetBrains Mono only.

A portable test (`apps/website/lib/brand/__tests__/design-rules.test.ts`)
scans site source for uppercase transforms, positive tracking, gradients,
shadows, blur, em-dashes in marketing copy, and banned fonts, with a short
explicit allowlist (live grid internals, fixtures, docs MDX body content).

### Logo and assets

- Wordmark: an orange dot followed by "pretable" in Hanken Grotesk 600,
  shipped as SVG (`public/brand/pretable-wordmark.svg`,
  `pretable-mark.svg`) and as a `Logo` component. Favicon and app icons
  from the mark.
- OG image regenerated by `scripts/generate-og-image.mjs`: white, wordmark
  top-left, 64px/600 title "The data grid for agents", muted line. 1200x630.
- `docs/brand/guidelines.md`: wordmark, colour, type, geometry, voice, the
  family relationship, do and don't.

## Positioning and copy

Single source: `apps/website/lib/positioning.ts`, read by hero, metadata,
OG, footer, `llms.txt`.

- H1: "The data grid for agents"
- Lede: "A React data grid that stays steady and readable while agents
  stream rows, rewrite cells and wrap long text."
- Title: "pretable: the data grid for agents" (smoke test pins `pretable`
  as the home title today; update the test with the title)
- Description (<=155 chars): "An open source React data grid built for
  agent-driven apps: streaming rows, wrapped text that holds its place, and
  bad writes refused with a reason."
- Footer line: "The data grid for agents."

Corrections required: remove "fastest"; remove "under 3,000 lines
combined" and the per-layer line claims unless verified; fix the dead
drawer anchors by removing the drawer; fix
`content/docs/headless/api-reference.mdx` GitHub org link
(`cacheplane/pretable`); fix "in flight" in
`content/docs/getting-started/index.mdx`.

## Pages

### Site chrome

- **Header**: logo; Docs, Agents, Streaming, Compare, Bench; GitHub link;
  primary ink pill "Get started". Links 15px/500 muted, hover surface pill,
  active tint, with ink text at weight 600. Below 1024px: a Menu button opening a full-screen dialog
  under the header with focus trap, scroll lock and Escape. On docs routes
  the row is full-bleed and adds the search trigger.
- **Footer** (all pages including docs and bench): top hairline, logo,
  footer line, GitHub and npm; four columns (Product, Docs, Compare,
  Family). Family lists threadplane, b4.run, hashbrown. Bottom row:
  "Built by LiveLoveApp · Brian Love" linking liveloveapp.com, MIT, and
  "Built in Bend, OR." (pinned by smoke). The existing mountain ridgeline
  stays, redrawn in neutral greys **[call]**.
- **404** (`app/not-found.tsx`).

### Home (`/`)

A normal scrolling page. The drawer, drawer handle, `useDrawer`,
`ScrollReveal`, `TrailMarker` and the four test-only components (`Nav`,
`Footer`, `Solution`, `CredibilityCards`) are deleted.

1. **Hero.** Centred h1, lede, primary pill "Get started", copy-command
   pill for the install line, text link "Copy agent prompt". Then the live
   streaming portfolio grid (`HeroGrid`) in a framed stage: 28px surface
   panel, white stage, load controls (Calm, Active, Volatile) in the frame
   toolbar. The stage has a fixed height per breakpoint so nothing shifts.
2. **What agents do to a table.** Alternating text and live-demo cards,
   reusing the existing live grids: streaming rows and text; wrapped text
   with zero drift; rejected writes; 2,500 by 500 scale; resize and
   reorder. Each card: h3, two sentences, one text link into docs.
3. **How it works.** "Layout by math." Three tinted cards joined by
   arrows: text, layout, renderer. Claims limited to what the code does.
4. **Tint band (the one accent band).** "Agents can read it too.":
   `llms.txt`, Markdown routes for every docs page, "Copy for agent" on
   every example, a copyable setup prompt. Three hairline-separated points.
5. **In your codebase.** Code beside its live result.
6. **Measured, with caveats.** The comparison as a hairline table with
   numbers linked to `/bench`, and one honest sentence on where pretable
   is at parity.
7. **Everything a grid needs.** Hairline three-column facts list (sort,
   filter, group, edit, clipboard, CSV and Excel export, pinning,
   keyboard and screen-reader support), each linking to its docs page.
8. **FAQ.** Native `<details>`, tinted 16px rows.
9. **Closing CTA.** Heading and one sentence with links.

Keep the IDs and test IDs the feature e2e specs use (`#scale`,
`#column-layout`, `#rejected-writes`, `scale-counter`, `reset-layout`,
`rw-banner`, `rw-corrupt`, `rw-refetch`, `hero-bezel`, `paste-summary`,
grid accessible names). Tests that pin the drawer are rewritten.

### Landing pages (new; one shared `LandingPage` template)

Template: centred hero up to 960px (h1 about 20ch, 19px lede at 52ch,
actions 40px below), a live demo stage, three to four content sections on
the shared geometry, closing CTA. Each route is added to
`lib/seo/routes.ts` (new kind `landing`), the sitemap sources, and
`llms.txt`.

- `/agents`: the positioning page. What an agent-driven app does to a
  grid, the rejected-write seam, streaming, machine-readable docs, setup
  prompt.
- `/streaming`: streaming rows and streaming cell text, selection and
  focus that survive updates, the stream adapter.
- `/compare`: pretable against AG Grid, MUI X and TanStack Table, feature
  matrix plus bench-linked numbers and caveats.
- `/bench`: existing page restyled on the shared primitives, with the
  header and footer.

### Docs

- Shell on the new geometry: 264px surface sidebar (from 1024px), article
  `min(840px, 70ch + gutters)`, 192px sticky TOC (from 1280px), breadcrumbs,
  page header with "Copy as Markdown", previous and next cards, footer.
- Sidebar: 44px visible search trigger (also in the phone toolbar), section
  groups, 36px links at 14px, active item tint with ink text.
- Phone: 48px header, Menu button (keep `button[aria-label="Menu"]
[data-hydrated]` present on all widths; e2e waits on it), drawer with
  focus trap and scroll lock, visible search.
- Prose per the type table. Links underlined at 3px offset in accent
  strong. Tables: hairlines, 14px, horizontal scroll region with focus.
- MDX components restyled: Callout (tinted 20px card, no left border,
  token colours instead of raw Tailwind palette), Card and CardGroup, Tabs
  and CodeGroup, Steps, Frame, Prompt, CodeBlock and CodeSurface (ink code
  panel, 16px radius, 44px copy button), `ExampleShell` (same DOM
  contract: both panes mounted, `inert` not `display:none`, fixed height).
- Syntax theme moves to a dark theme on the ink code background at every
  hard-coded site (`lib/docs/load.ts`, `lib/docs/examples/load.ts`,
  `CodeBlock.tsx`, the code-group fixture and the MdxRenderer test).
- `/docs` keeps its 308 redirect to getting-started (smoke-pinned).

### API reference (`/docs/{grid,headless,streaming}/api-reference`)

Content and headings unchanged. Presentation: mono symbol headings with
anchor links, signature blocks on the ink code panel, property tables with
a mono name column, type cells in mono with wrapping, and on phones tables
reflow to stacked definition rows so nothing scrolls sideways. A short
on-page index at the top of each page links to its sections.

### Live grids

The shipped theme is not edited. Site level, the page sets
`--pretable-font-sans` (and mono) to the site fonts so grids match the
page. Docs examples that demonstrate the default theme keep stock values,
because docs token tables are pinned to them.

## Constraints

- Node 24. Read `node_modules/next/dist/docs` before writing Next code
  (`apps/website/AGENTS.md`).
- `packages/*` are not touched.
- Guards that must stay green: `docs-api-surface`, `nav`, `docs-links`,
  examples registry, SEO (`content-metadata`, `routes`, `page`,
  `crawler-assets`), sitemap generation, `enumerations-cover-the-tree`.
- Required checks: test, typecheck, lint, format, build, packaging, API
  extractor freshness, Playwright smoke against the preview, security audit.
- 15 `/fixtures/*` pages keep working.
- Work stays in this worktree; nothing is pushed before Brian's review.

## Execution

1. **Foundation** (one agent, sequential): tokens, fonts, global CSS,
   primitives (`Container`, `Section`, `SectionHeading`, `Button`, `Card`,
   `Panel`, `DemoStage`, `CopyCommand`, `TextLink`, `Logo`, `FAQ`), header,
   footer, positioning module, brand docs, design-rules test.
2. **Build-out** (parallel agents on disjoint files): home; landing pages
   and bench; docs shell and MDX components; API reference presentation;
   logo, favicon, OG, SEO routes and `llms.txt`.
3. **Integration**: tests rewritten, all gates run locally.
4. **Polish**: scripted screenshots at 320, 390, 768, 1280 and 1920 for
   every page type; measure edges, paddings and gaps against the geometry;
   fix; repeat until a pass finds nothing.
5. **Responsive audit**: overflow, touch targets, nav, tables, code, grids.
6. **Independent review**: design fidelity, accessibility, code
   correctness, copy and claims. Findings verified before fixing.
7. One local commit series on this branch; PR opened only after Brian's review.

## Left to the builder

Exact component markup, Tailwind versus plain CSS per component (apps may
use either), demo stage heights, FAQ wording, and the feature matrix rows
on `/compare`, provided every claim is checked against the repo.
