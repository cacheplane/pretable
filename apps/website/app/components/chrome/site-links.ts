import { REPOSITORY_URL } from "../../../lib/seo/page";

export interface SiteLink {
  label: string;
  href: string;
}

export const GITHUB_URL = REPOSITORY_URL;
export const NPM_URL = "https://www.npmjs.com/package/@pretable/react";
export const GET_STARTED: SiteLink = {
  label: "Get started",
  href: "/docs/getting-started",
};

export const HEADER_LINKS: readonly SiteLink[] = [
  { label: "Docs", href: "/docs/getting-started" },
  { label: "Agents", href: "/agents" },
  { label: "Streaming", href: "/streaming" },
  { label: "Compare", href: "/compare" },
  { label: "Bench", href: "/bench" },
];

export const FOOTER_COLUMNS: readonly {
  title: string;
  links: readonly SiteLink[];
}[] = [
  {
    title: "Product",
    links: [
      { label: "Agents", href: "/agents" },
      { label: "Streaming", href: "/streaming" },
      { label: "Bench", href: "/bench" },
      { label: "Brand", href: "/brand" },
    ],
  },
  {
    title: "Docs",
    links: [
      { label: "Getting started", href: "/docs/getting-started" },
      { label: "Grid", href: "/docs/grid" },
      { label: "Server-side data", href: "/docs/server-data" },
      { label: "Headless engine", href: "/docs/headless" },
      { label: "Streaming adapter", href: "/docs/streaming" },
      { label: "Theming", href: "/docs/theming" },
    ],
  },
  {
    title: "Compare",
    links: [
      { label: "Grid comparison", href: "/compare" },
      { label: "Bench results", href: "/bench" },
      { label: "Bench source", href: `${GITHUB_URL}/tree/main/apps/bench` },
    ],
  },
  {
    title: "Family",
    links: [
      { label: "threadplane", href: "https://threadplane.ai" },
      { label: "b4.run", href: "https://b4.run" },
      { label: "hashbrown", href: "https://hashbrown.dev" },
    ],
  },
];

/** The Docs link covers every docs page, not only the page it points at. */
export function isActiveLink(href: string, pathname: string | null): boolean {
  if (!pathname) return false;
  const root = href.startsWith("/docs/") ? "/docs" : href;
  return pathname === root || pathname.startsWith(`${root}/`);
}
