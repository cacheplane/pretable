"use client";

import { useEffect, useRef, useState } from "react";

import { Button, CheckIcon, CopyIcon, type ButtonProps } from "../ui";

const SHOW_MS = 1600;

export interface CopyButtonProps {
  text: string;
  /** Visible label, and the accessible name. */
  label: string;
  variant?: ButtonProps["variant"];
}

/** A pill that copies `text`, and says whether it worked. */
export function CopyButton({
  text,
  label,
  variant = "primary",
}: CopyButtonProps) {
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    let next: "copied" | "failed" = "copied";
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      next = "failed"; // Refused, or an insecure context.
    }
    setResult(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setResult(null), SHOW_MS);
  };

  return (
    <>
      <Button aria-label={label} onClick={copy} size="lg" variant={variant}>
        {result === "copied" ? <CheckIcon size={18} /> : <CopyIcon size={18} />}
        {/* Both labels share one grid cell, so the pill keeps its width. */}
        <span className="grid">
          <span
            className={`col-start-1 row-start-1 ${result ? "invisible" : ""}`}
          >
            {label}
          </span>
          <span
            aria-hidden="true"
            className={`col-start-1 row-start-1 ${result ? "" : "invisible"}`}
          >
            {result === "failed" ? "Copy failed" : "Copied"}
          </span>
        </span>
      </Button>
      <span className="sr-only" role="status">
        {result === "copied" ? "Copied" : result ? "Copy failed" : ""}
      </span>
    </>
  );
}
