"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "./ui/Button";
import { CheckIcon, CopyIcon } from "./ui/icons";

const SHOW_MS = 1600;

export interface CopyPromptButtonProps {
  prompt: string;
  label?: string;
  /** `link` sits beside other actions as text, `button` stands on its own. */
  variant?: "link" | "button";
}

/** Copies an agent prompt. The icon and a status message confirm it. */
export function CopyPromptButton({
  prompt,
  label = "Copy agent prompt",
  variant = "link",
}: CopyPromptButtonProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
    } catch {
      return; // Refused: permissions, or an insecure context.
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), SHOW_MS);
  };

  const content = (
    <>
      {copied ? <CheckIcon size={18} /> : <CopyIcon size={18} />}
      {label}
    </>
  );

  return (
    <>
      {variant === "button" ? (
        <Button onClick={copy} size="lg">
          {content}
        </Button>
      ) : (
        <button
          className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-input text-ui font-semibold text-accent-strong underline-offset-[3px] hover:text-accent-strong-hover hover:underline"
          onClick={copy}
          type="button"
        >
          {content}
        </button>
      )}
      <span className="sr-only" role="status">
        {copied ? "Copied" : ""}
      </span>
    </>
  );
}
