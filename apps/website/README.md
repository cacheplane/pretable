# @pretable/app-website

The source of [pretable.ai](https://pretable.ai): the home page, the landing pages (`/agents`, `/streaming`, `/compare`, `/bench`, `/brand`) and the docs at `/docs/*`.

## Design system

The look of the site is specified in [`docs/brand/guidelines.md`](../../docs/brand/guidelines.md) and [`docs/brand/design-rules.md`](../../docs/brand/design-rules.md), and rendered at `/brand`.

- **Tokens** are in `app/styles/tokens.css`. `app/globals.css` maps them to Tailwind utilities. They are separate from the grid's own `--pretable-*` tokens, except that `globals.css` points the grid's two font tokens at the site's fonts.
- **Primitives** are in `app/components/ui`, exported from its `index.ts`.
- **Header, mobile navigation and footer** are in `app/components/chrome`, mounted by the root layout on every route except `/fixtures/*`.
- **Standing copy** (tagline, description, footer line) is in `lib/positioning.ts`.
- **Fonts** are Hanken Grotesk and JetBrains Mono, self-hosted through `@fontsource-variable/*`.
- `lib/brand/__tests__/design-rules.test.ts` enforces the checkable rules.

## Pages

- **Home** (`app/page.tsx`): an ordinary scrolling page. Its sections are in `app/components/home`, in page order. The hero grid is `app/components/HeroGrid.tsx` with its parts in `app/components/heroGrid`; the other live grids are in `app/components/showcase` and mount when they come near the viewport.
- **Landing pages** (`app/agents`, `app/streaming`, `app/compare`, `app/bench`, `app/brand`): shared blocks are in `app/components/landing`.
- **Docs** (`app/docs`): MDX from `content/docs`, framed by `app/components/docs`. The sidebar order is `app/docs/_nav.ts`. The docs shell brings its own menu and search below 1024px, so the site header leaves both out on docs routes.
- **Fixtures** (`app/fixtures`): bare pages for the e2e specs. They ship, unlinked and noindex.

A new page needs an entry in `lib/seo/routes.ts`, which feeds the sitemap, and a descriptor in `lib/seo/landing.ts`, which feeds its metadata and `llms.txt`.

## Testing

`apps/website/__tests__/` and the `__tests__` folders beside the code hold the Vitest suites. There are no snapshots and no visual regression tests.

Run locally: `pnpm --filter @pretable/app-website test`.

`apps/website/e2e/` holds Playwright **production smoke** specs. They run against the deployed origin (`BASE_URL`, defaults to `https://pretable.vercel.app`) and cover the home page, the landing pages, the docs and the fixtures in Chromium and WebKit. Firefox runs only the tests with `@firefox` in their title; set `PRETABLE_FIREFOX_ALL=1` to run every spec there. The specs are excluded from Vitest discovery via `vitest.config.ts`.

Run locally against prod: `pnpm --filter @pretable/app-website smoke`.

## Deploys

Production deploys are owned by `.github/workflows/ci.yml`, **not** Vercel's git integration. The Vercel project's "Ignored Build Step" is set to `exit 0` server-side so `git push` to GitHub does not trigger a Vercel build directly — CI is the single source.

Two jobs in `ci.yml` handle this:

- `deploy-prod` — runs on push to `main`, gated on `test`, `typecheck`, `lint`, `format`, `build` passing. Calls `vercel pull --environment=production` → `vercel build --prod` → `vercel deploy --prebuilt --prod`, waits for the public alias `pretable.vercel.app` to atomically swap, then runs the Playwright smoke against the live origin. Traces are uploaded as an artifact on failure.
- `deploy-preview` — runs on `pull_request` events. Calls `vercel pull --environment=preview` → `vercel build` → `vercel deploy --prebuilt`, then posts (or updates) a sticky comment on the PR with the preview URL. Preview URLs (`*-cacheplane.vercel.app`) are gated by Vercel deployment protection — load them while signed into the `cacheplane` Vercel team.
- `smoke-preview` — verifies the preview deployment after `deploy-preview`. If `VERCEL_AUTOMATION_BYPASS_SECRET` is configured, it sends Vercel's protection-bypass headers through Playwright and runs the Chromium smoke suite against the protected preview. Without that optional secret, it verifies protected-preview readiness with `vercel curl` and records the browser-smoke skip in the job summary.

Live origins:

- Production alias: <https://pretable.vercel.app>
- Custom domain: <https://pretable.ai> (added to the project; DNS via Vercel nameservers)

Required GitHub secrets (managed at the repo level): `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`. Optional for browser smoke against protected previews: `VERCEL_AUTOMATION_BYPASS_SECRET`.
