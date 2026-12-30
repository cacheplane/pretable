import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from "react";

import { cx } from "./cx";
import { SmartLink } from "./SmartLink";

const VARIANTS = {
  primary:
    "border-ink bg-ink text-page hover:border-ink-hover hover:bg-ink-hover",
  secondary:
    "border-surface bg-surface text-ink hover:border-surface-hover hover:bg-surface-hover",
  outline: "border-rule-strong bg-page text-ink hover:bg-surface",
  ghost: "border-transparent bg-transparent text-ink hover:bg-surface",
} as const;

/* md is 36px tall. The ::before extends its hit area to 44px without moving
   anything, so it stays a valid touch target. */
const SIZES = {
  md: "h-9 px-4 text-caption before:absolute before:-inset-y-[5px] before:inset-x-0",
  lg: "h-11 px-5 text-ui",
} as const;

interface ButtonStyleProps {
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
}

export type ButtonProps = ButtonStyleProps &
  (
    | (AnchorHTMLAttributes<HTMLAnchorElement> & { href: string })
    | (ButtonHTMLAttributes<HTMLButtonElement> & { href?: undefined })
  );

/**
 * The site's pill button. With `href` it renders a link (Next's Link for site
 * paths, an anchor otherwise), without it a `<button type="button">`.
 * Primary is ink. It is never the accent.
 */
export function Button({
  variant = "primary",
  size = "md",
  className,
  ...rest
}: ButtonProps) {
  const shared = {
    className: cx(
      "relative inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-pill border font-semibold whitespace-nowrap no-underline transition-colors duration-150",
      "disabled:cursor-not-allowed disabled:opacity-50",
      VARIANTS[variant],
      SIZES[size],
      className,
    ),
    "data-variant": variant,
    "data-size": size,
  };
  return rest.href === undefined ? (
    <button type="button" {...rest} {...shared} />
  ) : (
    <SmartLink {...rest} {...shared} />
  );
}
