import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { AA_TEXT, contrastRatio, TEXT_PAIRS } from "../contrast";
import { readColorTokens } from "../tokens";

/**
 * Enforces the checkable part of docs/brand/design-rules.md on website source:
 * every .ts, .tsx and .css file under app/ and lib/, tests excluded. Comments
 * are stripped first, so a comment may name what the code may not do.
 */
const RULES = {
  "uppercase text": [
    /(?<![\w-])uppercase(?![\w-])/,
    /font-variant(?:-caps)?:\s*(?:all-)?small-caps/,
  ],
  "positive letter-spacing": [
    /\btracking-(?:wide|wider|widest)\b/,
    /\btracking-\[0*\.?\d/,
    /letter-spacing:\s*(?!0(?:[a-z%]*)\s*[;}])\d*\.?\d/,
    /letterSpacing:\s*["'`]?(?!0["'`,\s}])\d*\.?\d/,
  ],
  gradient: [
    /gradient\(/,
    /\bbg-(?:gradient|linear|radial|conic)-/,
    /<(?:linear|radial)Gradient/,
  ],
  shadow: [
    /(?<![\w-])(?:drop-|text-|inset-)?shadow-(?:2xs|xs|sm|md|lg|xl|2xl|inner|\[|\()/,
    /className=\{?["'`][^"'`]*(?<![\w-])shadow(?![\w-])/,
    /(?:box|text)-shadow:(?!\s*none)/,
    /(?:box|text)Shadow:(?!\s*["'`]none)/,
    /drop-shadow\(/,
  ],
  "blur or glass": [
    /\b(?:backdrop-)?blur-(?:\w|\[)/,
    /backdrop-filter:(?!\s*none)/,
    /\bblur\(/,
  ],
  "banned font": [
    /\b(?:Fraunces|Geist|Space Grotesk|Instrument Serif)\b/i,
    /(?<![\w-])Inter(?: Variable|(?=["',]))/,
    /(?<![\w-])font-(?:display|serif)\b/,
    /@fontsource(?:-variable)?\/(?!hanken-grotesk|jetbrains-mono)/,
    /next\/font\/google/,
  ],
  "accent as text": [
    /\btext-accent(?![\w-])/,
    /(?<![\w-])color:\s*var\(--pt-accent\)/,
  ],
  "em-dash in copy": [/\u2014|&mdash;|\\u2014/],
} as const satisfies Record<string, readonly RegExp[]>;

type Rule = keyof typeof RULES;

interface Allowance {
  /** A file, or a directory ending in `/`, relative to apps/website. */
  path: string;
  /** Rules it may break. Omitted means all of them. */
  rules?: readonly Rule[];
  reason: string;
}

const PERMANENT: readonly Allowance[] = [
  {
    path: "app/fixtures/",
    reason: "Playwright-only pages, noindex, never linked",
  },
  {
    path: "app/api/",
    rules: ["em-dash in copy"],
    reason: "sample data served to docs examples, not site copy",
  },
  {
    path: "app/components/heroGrid/cells.module.css",
    rules: ["shadow"],
    reason: "live grid: the price tick flash is an inset cell edge",
  },
  {
    path: "app/components/heroGrid/commentary.ts",
    rules: ["em-dash in copy"],
    reason: "live grid: simulated analyst text streamed into cells",
  },
  {
    path: "app/components/heroGrid/recordings/",
    rules: ["em-dash in copy"],
    reason: "generated recording of that analyst text",
  },
  {
    path: "app/components/heroGrid/scripts/",
    rules: ["em-dash in copy"],
    reason: "generates the recording",
  },
  {
    path: "lib/docs/examples/markers.ts",
    rules: ["em-dash in copy"],
    reason: "build error for authors, never rendered",
  },
];

/*
 * ===========================================================================
 * TEMPORARY: files from before the redesign. Delete each line as its file is
 * rebuilt or removed. This list must be empty when the redesign ships.
 * ===========================================================================
 */
const TEMPORARY: readonly Allowance[] = [
  // Home
  { path: "app/components/CodeExample.tsx", reason: "old home page" },
  { path: "app/components/ColumnLayoutShowcase.tsx", reason: "old home page" },
  { path: "app/components/ComparisonTable.tsx", reason: "old home page" },
  { path: "app/components/CredibilityCards.tsx", reason: "old home page" },
  { path: "app/components/CtaSection.tsx", reason: "old home page" },
  { path: "app/components/DrawerHandle.tsx", reason: "old home page" },
  { path: "app/components/DrawerHero.tsx", reason: "old home page" },
  { path: "app/components/FeatureGrid.tsx", reason: "old home page" },
  { path: "app/components/HowItWorks.tsx", reason: "old home page" },
  { path: "app/components/howItWorksLayers.ts", reason: "old home page" },
  { path: "app/components/NavBar.tsx", reason: "old home page" },
  { path: "app/components/PipelineDiagram.tsx", reason: "old home page" },
  { path: "app/components/ReceiptsBand.tsx", reason: "old home page" },
  {
    path: "app/components/RejectedWritesShowcase.tsx",
    reason: "old home page",
  },
  { path: "app/components/ScaleShowcase.tsx", reason: "old home page" },
  { path: "app/components/Solution.tsx", reason: "old home page" },
  { path: "app/components/StreamingByDesign.tsx", reason: "old home page" },
  { path: "app/components/TopControlBar.tsx", reason: "old home page" },
  { path: "app/components/topControlBar.module.css", reason: "old home page" },
  {
    path: "app/components/heroGrid/heroGrid.module.css",
    reason: "old home page",
  },
  {
    path: "app/components/heroGrid/portfolioSummary.module.css",
    reason: "old home page",
  },
  { path: "app/components/heroGrid/qty-edit.ts", reason: "old home page" },
  {
    path: "app/components/heroGrid/qtyEditor.module.css",
    reason: "old home page",
  },
  {
    path: "app/components/heroGrid/sidebar/sidebar.module.css",
    reason: "old home page",
  },
  {
    path: "app/components/showcase/RejectedWritesGrid.tsx",
    reason: "old home page",
  },
  { path: "app/components/showcase/ScaleGrid.tsx", reason: "old home page" },
  {
    path: "app/styles/marketing-components.css",
    reason: "styles only the old Nav and Footer",
  },
  // Landing
  { path: "app/bench/page.tsx", reason: "old bench page" },
  // Docs
  { path: "app/components/docs/DocsBreadcrumb.tsx", reason: "old docs shell" },
  {
    path: "app/components/docs/DocsMobileDrawer.tsx",
    reason: "old docs shell",
  },
  { path: "app/components/docs/DocsPageHeader.tsx", reason: "old docs shell" },
  { path: "app/components/docs/DocsPrevNext.tsx", reason: "old docs shell" },
  { path: "app/components/docs/DocsSearch.tsx", reason: "old docs shell" },
  { path: "app/components/docs/DocsSidebar.tsx", reason: "old docs shell" },
  { path: "app/components/docs/DocsTOC.tsx", reason: "old docs shell" },
  { path: "app/components/docs/mdx/Card.tsx", reason: "old docs shell" },
  { path: "app/components/docs/mdx/CodeGroup.tsx", reason: "old docs shell" },
  { path: "app/components/docs/mdx/CodeSurface.tsx", reason: "old docs shell" },
  {
    path: "app/components/docs/mdx/ExampleShell.tsx",
    reason: "old docs shell",
  },
  { path: "app/components/docs/mdx/Prompt.tsx", reason: "old docs shell" },
  { path: "app/components/docs/mdx/Steps.tsx", reason: "old docs shell" },
  { path: "app/components/docs/mdx/Tabs.tsx", reason: "old docs shell" },
  // SEO
  {
    path: "app/docs/[[...slug]]/page.tsx",
    rules: ["em-dash in copy"],
    reason: "old page title separator",
  },
];

const ROOT = process.cwd();

function sourceFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap(
    (entry) => {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        return entry.name === "__tests__" ? [] : sourceFiles(path);
      }
      return /\.(?:tsx?|css)$/.test(path) &&
        !/\.(?:test|spec|d)\.tsx?$/.test(path)
        ? [path]
        : [];
    },
  );
}

function withoutComments(path: string, source: string): string {
  if (path.endsWith(".css")) return source.replace(/\/\*[\s\S]*?\*\//g, "");
  return ts.transpileModule(source, {
    fileName: path,
    compilerOptions: {
      jsx: ts.JsxEmit.Preserve,
      module: ts.ModuleKind.ESNext,
      removeComments: true,
      target: ts.ScriptTarget.ESNext,
    },
  }).outputText;
}

const FILES = ["app", "lib"].flatMap(sourceFiles).map((path) => ({
  path: relative(ROOT, join(ROOT, path)).split(sep).join("/"),
  code: withoutComments(path, readFileSync(join(ROOT, path), "utf8")),
}));

function isAllowed(path: string, rule: Rule): boolean {
  return [...PERMANENT, ...TEMPORARY].some(
    (entry) =>
      (entry.path.endsWith("/")
        ? path.startsWith(entry.path)
        : path === entry.path) &&
      (entry.rules === undefined || entry.rules.includes(rule)),
  );
}

function breaks(rule: Rule, code: string): boolean {
  return RULES[rule].some((pattern) => pattern.test(code));
}

describe("design rules (docs/brand/design-rules.md)", () => {
  it("scans the site's source", () => {
    const paths = FILES.map(({ path }) => path);
    expect(paths).toContain("app/globals.css");
    expect(paths).toContain("app/components/ui/Button.tsx");
    expect(paths).toContain("lib/positioning.ts");
  });

  it.each(Object.keys(RULES) as Rule[])("has no %s", (rule) => {
    const offenders = FILES.filter(
      ({ path, code }) => breaks(rule, code) && !isAllowed(path, rule),
    ).map(({ path }) => path);
    expect(offenders).toEqual([]);
  });

  it("allows only paths that exist, each with a reason", () => {
    // PERMANENT only: a TEMPORARY file may be deleted by the work it waits on.
    for (const { path, reason } of PERMANENT) {
      expect(FILES.some((file) => file.path.startsWith(path))).toBe(true);
      expect(reason).not.toBe("");
    }
  });

  // A pattern that matches nothing passes forever, so prove each one can fail.
  it.each([
    ["uppercase text", 'className="text-ui uppercase"'],
    ["uppercase text", "text-transform: uppercase;"],
    ["positive letter-spacing", 'className="tracking-[0.14em]"'],
    ["positive letter-spacing", "letter-spacing: 0.06em;"],
    ["gradient", "background: linear-gradient(red, blue);"],
    ["shadow", 'className="rounded-card shadow-lg"'],
    ["shadow", 'className="border shadow md:hidden"'],
    ["shadow", "box-shadow: 0 1px 2px black;"],
    ["blur or glass", 'className="backdrop-blur-sm"'],
    ["banned font", 'font-family: "Inter Variable", sans-serif;'],
    ["accent as text", 'className="text-accent"'],
    ["em-dash in copy", "<p>Fast \u2014 and steady</p>"],
  ] as const)("catches %s in %s", (rule, code) => {
    expect(breaks(rule, code)).toBe(true);
  });

  it.each([
    ["positive letter-spacing", 'className="tracking-[-0.03em]"'],
    ["positive letter-spacing", "letter-spacing: -0.035em;"],
    ["positive letter-spacing", "letter-spacing: 0;"],
    ["shadow", "color: var(--pretable-shadow-header);"],
    ["shadow", "box-shadow: none;"],
    ["accent as text", 'className="text-accent-strong"'],
    ["banned font", "Interactive, Internal"],
  ] as const)("does not mistake %s in %s", (rule, code) => {
    expect(breaks(rule, code)).toBe(false);
  });
});

describe("contrast", () => {
  const colors = readColorTokens();

  it("computes WCAG ratios", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#767676")).toBeCloseTo(4.54, 2);
  });

  it.each(TEXT_PAIRS)("%s on %s meets AA", (text, background) => {
    expect(
      contrastRatio(colors[text], colors[background]),
    ).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it("keeps the raw accent out of the text pairs, because it fails", () => {
    expect(contrastRatio(colors.accent, colors.page)).toBeLessThan(AA_TEXT);
    expect(TEXT_PAIRS.map(([text]) => text)).not.toContain("accent");
  });
});
