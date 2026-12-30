import type { HTMLAttributes } from "react";

import { Container, type ContainerProps } from "./Container";
import { cx } from "./cx";

export interface SectionProps extends HTMLAttributes<HTMLElement> {
  /** Width of the Container the section wraps its children in. */
  size?: ContainerProps["size"];
  /**
   * Sets the content on the accent tint as one rounded band. At most one per
   * page (design rule 7).
   */
  tint?: boolean;
}

/**
 * Vertical rhythm for marketing pages: 96px above and below, 64px on phones.
 * Sections that are direct siblings collapse to a single gap. Supplies its own
 * Container, so do not nest another.
 */
export function Section({
  size,
  tint = false,
  className,
  children,
  ...rest
}: SectionProps) {
  return (
    <section
      className={cx("py-section [[data-section]+&]:pt-0", className)}
      data-section={tint ? "tint" : "plain"}
      {...rest}
    >
      <Container size={size}>
        {tint ? (
          <div className="rounded-card bg-accent-tint px-card-pad py-12 md:py-16">
            {children}
          </div>
        ) : (
          children
        )}
      </Container>
    </section>
  );
}
