import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Colour tokens in display order. Names match `--pt-*` in tokens.css. */
export const COLOR_TOKENS = [
  "page",
  "surface",
  "surface-hover",
  "ink",
  "ink-hover",
  "text-secondary",
  "text-muted",
  "rule",
  "rule-strong",
  "accent",
  "accent-strong",
  "accent-strong-hover",
  "accent-tint",
  "accent-tint-border",
  "selection",
  "code-bg",
  "code-fg",
  "ok",
  "warn",
  "danger",
] as const;

export type ColorToken = (typeof COLOR_TOKENS)[number];

/**
 * The colour values, read from app/styles/tokens.css so /brand and the contrast
 * test can never disagree with the stylesheet. Server and test use only: it
 * reads the file system, and assumes the working directory is apps/website.
 */
export function readColorTokens(): Record<ColorToken, string> {
  const css = readFileSync(
    join(process.cwd(), "app", "styles", "tokens.css"),
    "utf8",
  );
  return Object.fromEntries(
    COLOR_TOKENS.map((name) => {
      const value = css.match(
        new RegExp(`--pt-${name}:\\s*(#[0-9a-f]{6});`),
      )?.[1];
      if (!value) throw new Error(`--pt-${name} is not a hex in tokens.css`);
      return [name, value];
    }),
  ) as Record<ColorToken, string>;
}
