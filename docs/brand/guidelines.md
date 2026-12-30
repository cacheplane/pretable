# pretable brand guidelines

How pretable looks and sounds. The rules a change is checked against are in [design-rules.md](./design-rules.md). The same material, rendered with the real components, is at [/brand](https://pretable.ai/brand).

Values live in [`apps/website/app/styles/tokens.css`](../../apps/website/app/styles/tokens.css). If this page and that file disagree, the file is right.

## The family

pretable is one of four open source libraries by Brian Love of [LiveLoveApp](https://liveloveapp.com), alongside [threadplane](https://threadplane.ai), [b4.run](https://b4.run) and [hashbrown](https://hashbrown.dev). pretable, threadplane and b4.run are published under cacheplane on GitHub.

The sites share white pages, neutral surfaces, hairlines, Hanken Grotesk and pill buttons. Each product keeps its own accent and its own subject. pretable's accent is orange, and its subject is tables of data that change while people read them.

Every page footer credits LiveLoveApp and links the other libraries.

## Wordmark

An orange dot, then "pretable" in lowercase Hanken Grotesk at weight 600, tracked at -0.03em. The dot is `#ea580c`. The name is ink on light backgrounds and white on ink.

- Leave the width of the dot clear on every side.
- Keep the name at 16px or larger.
- In React, use the `Logo` component in `apps/website/app/components/ui`.
- Elsewhere, use `pretable-wordmark.svg`, or `pretable-mark.svg` in square places such as app icons. Both are in `apps/website/public/brand` and can be downloaded from [/brand](https://pretable.ai/brand).

## Color

| Role                | Token                      | Value     | On white | Use                                           |
| ------------------- | -------------------------- | --------- | -------- | --------------------------------------------- |
| Page                | `--pt-page`                | `#ffffff` | 1.0      | Pages, demo stages                            |
| Surface             | `--pt-surface`             | `#f7f7f8` | 1.1      | Panels, cards, secondary buttons, inline code |
| Surface hover       | `--pt-surface-hover`       | `#ececee` | 1.2      | Hovered surfaces                              |
| Ink                 | `--pt-ink`                 | `#0d0d0d` | 19.4     | Text, headings, primary buttons               |
| Ink hover           | `--pt-ink-hover`           | `#2a2a2a` | 14.4     | Hovered primary buttons                       |
| Secondary text      | `--pt-text-secondary`      | `#464646` | 9.4      | Longer body text                              |
| Muted text          | `--pt-text-muted`          | `#5d5d5d` | 6.6      | Ledes, captions, idle navigation              |
| Rule                | `--pt-rule`                | `#e8e8e8` | 1.2      | Hairlines                                     |
| Strong rule         | `--pt-rule-strong`         | `#c8ced8` | 1.6      | Field and outline button borders              |
| Accent              | `--pt-accent`              | `#ea580c` | 3.6      | Fills only: the dot, small signals            |
| Strong accent       | `--pt-accent-strong`       | `#c2410c` | 5.2      | Links, focus ring                             |
| Strong accent hover | `--pt-accent-strong-hover` | `#9a3412` | 7.3      | Hovered links, and links on a hovered surface |
| Accent tint         | `--pt-accent-tint`         | `#fff2ea` | 1.1      | Current item in navigation, one band per page |
| Accent tint border  | `--pt-accent-tint-border`  | `#f3d3c2` | 1.4      | Hairlines on the tint                         |
| Selection           | `--pt-selection`           | `#ffe1cf` | 1.2      | Selected text                                 |
| Code background     | `--pt-code-bg`             | `#0d0d0d` | 19.4     | Code panels                                   |
| Code text           | `--pt-code-fg`             | `#ececec` | 1.2      | Code text, 16.4 on the code background        |
| Success             | `--pt-ok`                  | `#1b7f3b` | 5.1      | Success messages                              |
| Caution             | `--pt-warn`                | `#8a5a00` | 5.9      | Warnings                                      |
| Error               | `--pt-danger`              | `#962e1f` | 7.8      | Errors                                        |

Ratios use the WCAG 2 formula. Text needs 4.5. Every permitted pair of text and background is listed in `apps/website/lib/brand/contrast.ts` and checked by a test.

Three results to remember:

- Orange `#ea580c` fails as text on every light background.
- Strong accent text passes on the page, surface (4.8) and tint (4.7), and fails on hovered surfaces (4.4). Use the hover shade there.
- Muted text passes on all four light backgrounds, down to 5.6.

The site is light only.

## Type

Hanken Grotesk for all text and JetBrains Mono for code. Both are self-hosted. Headings are weight 600, sentence case, with balanced lines.

On landing pages only the hero and the closing call to action are centered. Every heading between them is left-aligned.

| Style      | Size                        | Line height | Tracking |
| ---------- | --------------------------- | ----------- | -------- |
| h1         | 42 to 64px, phones 30 to 40 | 1.04        | -0.035em |
| Home h2    | 36 to 56px, phones 26 to 34 | 1.05        | -0.035em |
| h2         | 30 to 40px, phones 26 to 34 | 1.15        | -0.025em |
| h3         | 28px, phones 22             | 1.25        | -0.02em  |
| Card title | 22px                        | 1.25        | -0.02em  |
| Lede       | 19px, phones 17             | 1.55        | 0        |
| Body       | 16px                        | 1.6         | 0        |
| Interface  | 15px                        | 1.5         | 0        |
| Caption    | 14px                        | 1.5         | 0        |
| Code       | 13.5px                      | 1.7         | 0        |

## Geometry

| Measure            | Phone | From 768px | From 1024px |
| ------------------ | ----- | ---------- | ----------- |
| Gutter             | 16px  | 24px       | 32px        |
| Section space      | 64px  | 96px       | 96px        |
| Heading to content | 48px  | 48px       | 48px        |
| Card gap           | 16px  | 16px       | 16px        |
| Card padding       | 24px  | 32px       | 48px        |

The container is 1180px wide and the wide container 1320px, both including gutters. Neighboring sections share one section space.

Corners are 28px on cards and panels, 20px on docs cards and callouts, 16px on code, FAQ rows and demo stages, 12px on menus and 8px on fields. Buttons and pills are fully round.

The header is 64px tall and white, with one hairline below it. Controls have a touch area at least 44px tall.

## Voice

Plain and specific. Use "we" or no subject. Write short statements about what the grid does, and name the thing: rows, cells, wrapped text, a rejected write.

- Give a number only with a link to the bench results that produced it, and say so when the grids did not do the same work.
- Say where pretable is level with other grids as readily as where it leads.
- Use sentence case, and no exclamation marks.
- Avoid: unlock, empower, cutting-edge, seamless, leverage, revolutionize, next-gen, AI-powered, supercharge.

The tagline is "The data grid for agents". It and the other standing copy live in `apps/website/lib/positioning.ts`.

## Do

- Show a live grid or real code.
- Use ink for the primary action.
- Mark the current item in navigation with the accent tint and ink text at weight 600. The tint is 1.1 to 1 on white, so it is never the only sign.
- Mark the selected tab the same way: the tint behind ink text, against muted text on the others.
- Separate things with space, a surface color or a hairline.

## Do not

- Mark a button, tab or navigation item with a line on one edge: no left bar, no underline bar.
- Recolor, outline or stretch the wordmark, or capitalize the name.
- Set text or icons in `#ea580c` on a light background.
- Fill a button with the accent.
- Add a tint or gray that is not a token.
- Show another company's logo as if it were a customer.
