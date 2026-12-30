"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "./ui/Button";
import { CheckIcon, CopyIcon } from "./ui/icons";

const SHOW_MS = 1600;
/** The prompt is not on the page, so a failure stays up long enough to read. */
const SHOW_FAILED_MS = 4000;
const LABEL = "Copy agent prompt";
const FAILED = "Copy failed";

export interface CopyPromptButtonProps {
  prompt: string;
  /** `link` sits beside other actions as text, `button` stands on its own. */
  variant?: "link" | "button";
}

/** Copies an agent prompt, then shows and announces whether it worked. */
export function CopyPromptButton({
  prompt,
  variant = "link",
}: CopyPromptButtonProps) {
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    let next: "copied" | "failed" = "copied";
    try {
      await navigator.clipboard.writeText(prompt);
    } catch {
      next = "failed"; // Refused: permissions, or an insecure context.
    }
    setResult(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () => setResult(null),
      next === "failed" ? SHOW_FAILED_MS : SHOW_MS,
    );
  };

  const failed = result === "failed";
  const content = (
    <>
      {result === "copied" ? <CheckIcon size={18} /> : <CopyIcon size={18} />}
      {/* Both share a grid cell, so the button keeps its width. */}
      <span className="grid text-left">
        <span
          className={`col-start-1 row-start-1 ${failed ? "invisible" : ""}`}
        >
          {LABEL}
        </span>
        {failed ? (
          <span className="col-start-1 row-start-1">{FAILED}</span>
        ) : null}
      </span>
    </>
  );

  return (
    <>
      {variant === "button" ? (
        <Button aria-label={LABEL} onClick={copy} size="lg">
          {content}
        </Button>
      ) : (
        <button
          aria-label={LABEL}
          className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-input text-ui font-semibold underline-offset-[3px] hover:underline ${failed ? "text-danger" : "text-accent-strong hover:text-accent-strong-hover"}`}
          onClick={copy}
          type="button"
        >
          {content}
        </button>
      )}
      {/* Beside the button: assistive technology ignores a status inside one. */}
      <span className="sr-only" role="status">
        {failed ? FAILED : result === "copied" ? "Copied" : ""}
      </span>
    </>
  );
}
