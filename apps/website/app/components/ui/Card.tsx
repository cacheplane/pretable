import type { HTMLAttributes } from "react";

import { cx } from "./cx";

export interface CardProps extends HTMLAttributes<HTMLElement> {
  as?: "div" | "article" | "li" | "section";
}

/** Surface card: 28px radius, 48/32/24px padding, no border, no elevation. */
export function Card({ as: Tag = "div", className, ...rest }: CardProps) {
  return (
    <Tag
      className={cx("min-w-0 rounded-card bg-surface p-card-pad", className)}
      {...rest}
    />
  );
}
