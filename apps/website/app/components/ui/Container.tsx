import type { HTMLAttributes } from "react";

import { cx } from "./cx";

export interface ContainerProps extends HTMLAttributes<HTMLDivElement> {
  /** `default` 1180px, `wide` 1320px. Both include the 16/24/32px gutters. */
  size?: "default" | "wide";
}

/** The one horizontal measure. Every page edge on the site comes from here. */
export function Container({
  size = "default",
  className,
  ...rest
}: ContainerProps) {
  return (
    <div
      className={cx(
        "mx-auto w-full px-site-gutter",
        size === "wide" ? "max-w-site-wide" : "max-w-site",
        className,
      )}
      {...rest}
    />
  );
}
