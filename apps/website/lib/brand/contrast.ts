import type { ColorToken } from "./tokens";

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio between two `#rrggbb` colours. */
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** WCAG AA for normal-size text. */
export const AA_TEXT = 4.5;

/**
 * Every text-on-background pair the site may use. A pair that is not listed is
 * not checked, so add it here before using it.
 *
 * Deliberately absent: `accent` as text anywhere (3.6:1 on the page), and
 * `accent-strong` or `ok` on `surface-hover` (4.4:1 and 4.3:1). A link on a
 * hovered surface uses `accent-strong-hover`.
 */
export const TEXT_PAIRS: readonly (readonly [
  text: ColorToken,
  background: ColorToken,
])[] = [
  ["ink", "page"],
  ["ink", "surface"],
  ["ink", "surface-hover"],
  ["ink", "accent-tint"],
  ["ink", "selection"],
  ["text-secondary", "page"],
  ["text-secondary", "surface"],
  ["text-secondary", "accent-tint"],
  ["text-muted", "page"],
  ["text-muted", "surface"],
  ["text-muted", "surface-hover"],
  ["text-muted", "accent-tint"],
  ["accent-strong", "page"],
  ["accent-strong", "surface"],
  ["accent-strong", "accent-tint"],
  ["accent-strong-hover", "page"],
  ["accent-strong-hover", "surface"],
  ["accent-strong-hover", "surface-hover"],
  ["accent-strong-hover", "accent-tint"],
  ["page", "ink"],
  ["page", "ink-hover"],
  ["code-fg", "code-bg"],
  ["ok", "page"],
  ["ok", "surface"],
  ["warn", "page"],
  ["warn", "surface"],
  ["danger", "page"],
  ["danger", "surface"],
];
