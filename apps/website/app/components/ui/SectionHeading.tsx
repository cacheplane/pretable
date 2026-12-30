import type { ReactNode } from "react";

import { cx } from "./cx";

export interface SectionHeadingProps {
  title: ReactNode;
  /** One paragraph, at most 46ch wide. */
  lede?: ReactNode;
  align?: "center" | "left";
  /** `home` is the larger home-page h2. */
  size?: "default" | "home";
  /** Goes on the heading, for in-page links and aria-labelledby. */
  id?: string;
  className?: string;
}

/** An h2 and optional lede, 48px above the section's content. No eyebrow. */
export function SectionHeading({
  title,
  lede,
  align = "center",
  size = "default",
  id,
  className,
}: SectionHeadingProps) {
  const centered = align === "center";
  return (
    <div
      className={cx("mb-heading-gap", centered && "text-center", className)}
      data-align={align}
    >
      <h2 className={size === "home" ? "text-h2-home" : "text-h2"} id={id}>
        {title}
      </h2>
      {lede ? (
        <p
          className={cx(
            "mt-4 max-w-[46ch] text-lede text-muted",
            centered ? "mx-auto text-balance" : "text-pretty",
          )}
        >
          {lede}
        </p>
      ) : null}
    </div>
  );
}
