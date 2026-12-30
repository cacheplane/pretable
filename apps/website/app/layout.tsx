import type { Metadata } from "next";

import { SiteChrome } from "./components/chrome/SiteChrome";
import { JsonLd } from "../lib/seo/JsonLd";
import {
  buildSiteSchema,
  HOME_PAGE_DESCRIPTOR,
  resolvePageMetadata,
  SITE_ORIGIN,
} from "../lib/seo/page";

import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_ORIGIN),
  ...resolvePageMetadata(HOME_PAGE_DESCRIPTOR),
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Tells Next to turn the CSS smooth scroll off while it changes page, so a new
  // page opens at its top. In-page jumps stay smooth.
  return (
    <html data-scroll-behavior="smooth" lang="en">
      <body>
        <JsonLd data={buildSiteSchema()} />
        <SiteChrome>{children}</SiteChrome>
      </body>
    </html>
  );
}
