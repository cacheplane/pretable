import type { Metadata } from "next";

import { OG_IMAGE_URL, SITE_NAME } from "../lib/seo/page";
import { Button, Container, TextLink } from "./components/ui";

const TITLE = "Page not found | pretable";
const DESCRIPTION = "There is no page at this address.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  // Each of these replaces the root layout's, which describe the home page. A
  // missing page has no address of its own, so there is no canonical or og:url.
  alternates: { canonical: null },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    siteName: SITE_NAME,
    images: [{ url: OG_IMAGE_URL, width: 1200, height: 630, alt: SITE_NAME }],
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
    images: [OG_IMAGE_URL],
  },
};

export default function NotFound() {
  return (
    <main>
      <Container className="py-24 text-center md:py-40">
        <h1 className="text-h1">Page not found</h1>
        <p className="mx-auto mt-6 max-w-[52ch] text-lede text-balance text-muted">
          There is no page at this address. Try the docs, or start from the home
          page.
        </p>
        <div className="mt-10 flex flex-wrap items-center justify-center gap-x-5 gap-y-3">
          <Button href="/docs/getting-started" size="lg">
            Go to the docs
          </Button>
          <TextLink href="/">Go to the home page</TextLink>
        </div>
      </Container>
    </main>
  );
}
