"use client";

import { CopyTextButton } from "./CopyTextButton";

export function CopyPromptButton({ text }: { text: string }) {
  return <CopyTextButton getText={() => text} label="Copy prompt" />;
}
