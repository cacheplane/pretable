import type { PageDescriptor } from "./page";

/** Metadata for the marketing pages, shared by each page and by the SEO tests. */
export const AGENTS_PAGE_DESCRIPTOR: PageDescriptor = {
  title: "A grid your agents can write to | pretable",
  description:
    "Agents add rows, rewrite cells and sometimes send bad data. See how pretable streams the good writes, rejects the bad ones and reports why.",
  canonicalPath: "/agents",
  schemaHeadline: "A grid your agents can write to",
  kind: "webPage",
};

export const STREAMING_PAGE_DESCRIPTOR: PageDescriptor = {
  title: "Stream rows and text into a React grid | pretable",
  description:
    "Connect LLM output, server-sent events or any async source to a React data grid. Updates are batched per frame and the reader keeps their place.",
  canonicalPath: "/streaming",
  schemaHeadline: "Stream rows and text into a React grid",
  kind: "webPage",
};

export const COMPARE_PAGE_DESCRIPTOR: PageDescriptor = {
  title: "AG Grid, MUI X and TanStack Table compared | pretable",
  description:
    "What each React grid includes, what we measured on wrapped text, and where pretable is level or behind. Every number links to its raw data.",
  canonicalPath: "/compare",
  schemaHeadline: "pretable, AG Grid, MUI X and TanStack Table compared",
  kind: "webPage",
};

export const BENCH_PAGE_DESCRIPTOR: PageDescriptor = {
  title: "Bench results | pretable",
  description:
    "pretable measured beside AG Grid Community, MUI X and TanStack Table on scrolling, sorting and filtering wrapped text, with the raw data.",
  canonicalPath: "/bench",
  schemaHeadline: "Bench results",
  kind: "webPage",
};

export const BRAND_PAGE_DESCRIPTOR: PageDescriptor = {
  title: "Brand: pretable",
  description:
    "The pretable wordmark, colours, type, geometry and interface parts, with the rules for using them.",
  canonicalPath: "/brand",
  schemaHeadline: "Brand",
  kind: "webPage",
};

/** In the order of the route registry. */
export const LANDING_PAGE_DESCRIPTORS: readonly PageDescriptor[] = [
  AGENTS_PAGE_DESCRIPTOR,
  STREAMING_PAGE_DESCRIPTOR,
  COMPARE_PAGE_DESCRIPTOR,
  BENCH_PAGE_DESCRIPTOR,
  BRAND_PAGE_DESCRIPTOR,
];
