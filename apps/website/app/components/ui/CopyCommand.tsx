"use client";

import { useEffect, useRef, useState } from "react";

import { cx } from "./cx";
import { CheckIcon, CopyIcon } from "./icons";

const SHOW_MS = 1600;

export interface CopyCommandProps {
  command: string;
  /** Accessible name of the copy button. */
  label?: string;
  className?: string;
}

/**
 * A shell command in a surface pill with a copy button. Wraps instead of
 * truncating on the narrowest phones.
 */
export function CopyCommand({
  command,
  label = "Copy install command",
  className,
}: CopyCommandProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
    } catch {
      return; // Refused (permissions, insecure context). The text is selectable.
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), SHOW_MS);
  };

  return (
    <div
      className={cx(
        "inline-flex h-11 max-w-full items-center rounded-pill bg-surface pl-4 max-[374px]:h-auto max-[374px]:rounded-code max-[374px]:text-left",
        className,
      )}
    >
      <code className="min-w-0 truncate font-mono text-caption text-ink max-[374px]:py-2.5 max-[374px]:whitespace-normal">
        {command}
      </code>
      <button
        aria-label={label}
        className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-pill text-muted transition-colors duration-150 hover:bg-surface-hover hover:text-ink"
        onClick={copy}
        type="button"
      >
        {copied ? <CheckIcon size={18} /> : <CopyIcon size={18} />}
      </button>
      <span className="sr-only" role="status">
        {copied ? "Copied" : ""}
      </span>
    </div>
  );
}
