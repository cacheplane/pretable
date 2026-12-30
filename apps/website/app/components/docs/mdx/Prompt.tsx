import type { ReactNode } from "react";

import { CopyPromptButton } from "../CopyPromptButton";

function flattenText(node: ReactNode): string {
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(flattenText).join("");
  if (node && typeof node === "object" && "props" in node) {
    return flattenText(
      (node as { props?: { children?: ReactNode } }).props?.children,
    );
  }
  return "";
}

export function Prompt({ children }: { children: ReactNode }) {
  const text = flattenText(children).trim();
  return (
    <aside
      aria-label="Prompt"
      className="my-6 rounded-docs-card bg-surface p-4 md:p-6"
    >
      <div className="mb-2 flex min-h-11 items-center justify-between gap-4">
        <p className="text-ui font-semibold text-ink">Prompt</p>
        <CopyPromptButton text={text} />
      </div>
      <div className="whitespace-pre-wrap font-mono text-code text-secondary wrap-anywhere">
        {children}
      </div>
    </aside>
  );
}
