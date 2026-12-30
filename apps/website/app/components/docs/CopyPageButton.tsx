"use client";

import { CopyTextButton } from "./CopyTextButton";

export function CopyPageButton({ path }: { path: string }) {
  return (
    <CopyTextButton
      getText={async () => {
        const response = await fetch(`${path}.md`);
        if (!response.ok) throw new Error(`${path}.md: ${response.status}`);
        return response.text();
      }}
      label="Copy as Markdown"
    />
  );
}
