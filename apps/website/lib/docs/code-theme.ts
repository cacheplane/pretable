import type { BundledTheme } from "shiki";

/**
 * The one syntax theme for code on the ink panel (`--pt-code-bg`). Every token
 * colour in it is at least 6.3:1 there, comments included; `code-theme.test.ts`
 * measures them.
 */
export const CODE_THEME = "github-dark-default" satisfies BundledTheme;
