import { docsNav } from "../../app/docs/_nav";
import { slugToContentPath } from "../docs/paths";

export interface SeoRoute {
  readonly path: string;
  readonly kind: "home" | "landing" | "bench" | "docs";
  /** Repository-root-relative paths used to discover the route's last change. */
  readonly sources: readonly string[];
}

/** The measured table on the home page and /compare. */
const AUGUST_BENCH: readonly string[] = [
  "apps/website/app/bench/data.ts",
  "status/milestones/2026-08-16-s2-comparative-pinned.json",
  "status/milestones/2026-08-16-s2-mount-and-interaction.json",
];

const HOMEPAGE_SOURCES: readonly string[] = [
  "apps/website/app/page.tsx",
  "apps/website/app/components/home",
  "apps/website/app/components/HeroGrid.tsx",
  "apps/website/app/components/heroGrid",
  "apps/website/app/components/showcase",
  "apps/website/content/examples/first-grid",
  "apps/website/lib/positioning.ts",
  ...AUGUST_BENCH,
];

const LANDING_BLOCKS = "apps/website/app/components/landing";

const landingRoutes: readonly SeoRoute[] = [
  {
    path: "/agents",
    kind: "landing",
    sources: [
      "apps/website/app/agents",
      LANDING_BLOCKS,
      "apps/website/app/components/home/agent-prompt.ts",
    ],
  },
  {
    path: "/streaming",
    kind: "landing",
    sources: ["apps/website/app/streaming", LANDING_BLOCKS],
  },
  {
    path: "/compare",
    kind: "landing",
    sources: [
      "apps/website/app/compare",
      LANDING_BLOCKS,
      "apps/website/app/bench/AugustTable.tsx",
      ...AUGUST_BENCH,
    ],
  },
];

const BENCH_SOURCES: readonly string[] = [
  "apps/website/app/bench",
  "status/milestones/2026-05-08-b2-comparative-bench.hypotheses.json",
  "status/milestones/2026-05-08-b2-scroll-summary.json",
  "status/milestones/2026-05-09-b2-h1-high-repeat-correction.json",
  "status/milestones/2026-05-09-b2-s5-s7-cross-validation.hypotheses.json",
  "status/milestones/2026-05-10-b2-sort-filter-summary.json",
  "status/milestones/2026-05-11-interaction-borderline-high-repeat.json",
  "status/milestones/2026-08-16-s2-comparative-pinned.json",
  "status/milestones/2026-08-16-s2-mount-and-interaction.json",
];

const docsRoutes: SeoRoute[] = docsNav.flatMap((section) =>
  section.items.map((item) => {
    const slug = item.href
      .replace(/^\/docs\/?/, "")
      .split("/")
      .filter(Boolean);

    return {
      path: item.href,
      kind: "docs",
      sources: [`apps/website/content/docs/${slugToContentPath(slug)}`],
    };
  }),
);

export const routes: readonly SeoRoute[] = [
  { path: "/", kind: "home", sources: HOMEPAGE_SOURCES },
  ...landingRoutes,
  { path: "/bench", kind: "bench", sources: BENCH_SOURCES },
  {
    path: "/brand",
    kind: "landing",
    sources: [
      "apps/website/app/brand",
      "apps/website/app/components/ui",
      "apps/website/app/styles/tokens.css",
    ],
  },
  ...docsRoutes,
];
