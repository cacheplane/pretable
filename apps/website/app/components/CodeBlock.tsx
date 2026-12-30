import { codeToHtml } from "shiki";

import { CODE_THEME } from "../../lib/docs/code-theme";

interface CodeBlockProps {
  code: string;
  lang?: string;
  /** Shown above the code, inside the panel. */
  filename?: string;
}

/**
 * Highlighted code on the ink panel, rendered on the server. The theme is
 * the docs one; its own background is dropped for the panel's.
 */
export async function CodeBlock({
  code,
  lang = "tsx",
  filename,
}: CodeBlockProps) {
  const html = await codeToHtml(code.trimEnd(), {
    lang,
    theme: CODE_THEME,
  });
  return (
    <div className="min-w-0 overflow-hidden rounded-code bg-code-bg text-code-fg">
      {filename ? (
        <p className="px-5 pt-4 font-mono text-code text-rule-strong md:px-6">
          {filename}
        </p>
      ) : null}
      <div
        className="font-mono text-code [&_code]:font-mono [&_pre]:m-0 [&_pre]:overflow-x-auto [&_pre]:bg-transparent! [&_pre]:px-5 [&_pre]:py-4 [&_pre]:outline-offset-[-4px] md:[&_pre]:px-6 md:[&_pre]:py-5"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}
