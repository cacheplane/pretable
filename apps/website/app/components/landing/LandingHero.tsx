import type { ReactNode } from "react";

import { Container } from "../ui";

export interface LandingHeroProps {
  title: string;
  lede: ReactNode;
  /** Buttons and links, 40px below the lede. */
  actions?: ReactNode;
  /** The live demo, on the full container width. */
  children?: ReactNode;
}

/**
 * The top of every landing page: a centred h1 (20ch), a 19px lede (52ch), the
 * actions, then the page's demo. It counts as a section, so the one after it
 * collapses its top padding.
 */
export function LandingHero({
  title,
  lede,
  actions,
  children,
}: LandingHeroProps) {
  return (
    <section className="pt-12 pb-section md:pt-24" data-section="hero">
      <Container>
        <div className="mx-auto max-w-[960px] text-center">
          <h1 className="mx-auto max-w-[20ch] text-h1">{title}</h1>
          <p className="mx-auto mt-6 max-w-[52ch] text-lede text-balance text-muted">
            {lede}
          </p>
          {actions ? (
            <div className="mt-10 flex flex-wrap items-center justify-center gap-x-5 gap-y-3">
              {actions}
            </div>
          ) : null}
        </div>
        {children ? <div className="mt-12 md:mt-16">{children}</div> : null}
      </Container>
    </section>
  );
}
