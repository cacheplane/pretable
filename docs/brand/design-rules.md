# Design rules

Every change to pretable.ai is checked against these rules. The visual values are in [guidelines.md](./guidelines.md).

1. **No eyebrows, kickers or numbered labels above headings.** A heading that needs a label above it needs better words.
2. **No rows of stat tiles.** A number means something in a sentence or a table row, next to what it measures.
3. **No identical cards with an icon on top, and no icons in rounded squares.** They look the same on every site and say nothing about this one.
4. **No dark call-to-action card.** A heading and a sentence with links ask just as clearly.
5. **No gradients, glows, coloured shadows or glass.** Depth comes from a surface colour or a hairline, so the live grid is the richest thing on the page.
6. **No uppercase or letter-spaced labels.** Sentence case is easier to read and suits short interface text.
7. **One accent, used for its listed roles.** Orange marks links, focus, the current item and small signals, and it stops marking anything once it is everywhere.
8. **Plain copy.** No em-dashes, no "not X, but Y", specific nouns, short statements, and none of the banned words in the guidelines. Readers trust claims they can check.
9. **At most one moving element per view besides a live grid.** No fade-ups on scroll, and a complete still state for people who ask for reduced motion. Movement should mean that data changed.
10. **Real product over illustration.** Live grids and real code show more than a drawing of them.
11. **Hanken Grotesk and JetBrains Mono only.** Two families keep the site consistent with its siblings, and mono stays a signal for code.

## How they are enforced

`apps/website/lib/brand/__tests__/design-rules.test.ts` runs with the website's tests. It reads every `.ts`, `.tsx` and `.css` file under `apps/website/app` and `apps/website/lib`, ignores comments and test files, and fails on:

- uppercase or small-caps text, and positive letter-spacing
- gradients, shadows, blur and backdrop filters
- fonts other than the two above
- the raw accent used as a text colour
- em-dashes
- a text and background pair below WCAG AA

Exceptions are listed in that file, each with a reason. Docs prose in `content/` and the example sources are not scanned. Rules 1 to 4, 7, 9 and 10, and most of 8, need a person to check them in review.
