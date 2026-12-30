import { cx } from "./cx";

export interface LogoProps {
  /** Wordmark font size in px. The dot scales with it. */
  size?: number;
  className?: string;
}

/**
 * The wordmark: an orange dot, then "pretable" in Hanken Grotesk 600. The text
 * is real text, so the accessible name is "pretable". Wrap it in a link where
 * it navigates. The wordmark inherits its colour; the dot is always the accent.
 */
export function Logo({ size = 21, className }: LogoProps) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-[0.36em] leading-none font-semibold tracking-[-0.03em]",
        className,
      )}
      style={{ fontSize: size }}
    >
      <svg
        aria-hidden="true"
        className="mt-[0.12em] size-[0.52em] shrink-0 fill-accent"
        focusable="false"
        viewBox="0 0 10 10"
      >
        <circle cx="5" cy="5" r="5" />
      </svg>
      pretable
    </span>
  );
}
