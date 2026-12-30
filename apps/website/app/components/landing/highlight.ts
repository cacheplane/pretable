import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { codeToHtml } from "shiki";

import { CODE_THEME } from "../../../lib/docs/code-theme";

/**
 * Reads a file from ./samples and highlights it. The samples are real modules,
 * so `tsc` fails when one stops matching the public API.
 */
export async function loadSample(name: `${string}.tsx`): Promise<string> {
  const source = await readFile(
    join(process.cwd(), "app/components/landing/samples", name),
    "utf8",
  );
  return codeToHtml(source.trimEnd(), {
    lang: "tsx",
    theme: CODE_THEME,
    // The panel is the scroller and takes the focus; the <pre> must not as well.
    tabindex: false,
  });
}
