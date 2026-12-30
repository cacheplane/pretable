import type { Metadata } from "next";

import { Button, Container, TextLink } from "./components/ui";

export const metadata: Metadata = {
  title: "Page not found | pretable",
  description: "There is no page at this address.",
  // The root layout's points at the home page.
  alternates: { canonical: null },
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
