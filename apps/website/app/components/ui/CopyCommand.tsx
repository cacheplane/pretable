"use client";

import { Fragment, useEffect, useRef, useState } from "react";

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
 * A shell command in a surface pill with a copy button. If the clipboard refuses,
 * it says so where the command was, then shows the command again. A command that
 * does not fit wraps, so it can always be read in full.
 */
export function CopyCommand({
  command,
  label = "Copy install command",
  className,
}: CopyCommandProps) {
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    let next: "copied" | "failed" = "copied";
    try {
      await navigator.clipboard.writeText(command);
    } catch {
      next = "failed"; // Refused, or an insecure context.
    }
    setResult(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setResult(null), SHOW_MS);
  };

  return (
    <div
      className={cx(
        // 22px is a pill on one line and stays a tidy corner on two.
        "inline-flex min-h-11 max-w-full items-center rounded-[22px] bg-surface pl-4 text-left",
        className,
      )}
    >
      {/* The two share a grid cell, so the pill keeps its size. */}
      <span className="grid min-w-0 items-center">
        <code
          className={cx(
            "col-start-1 row-start-1 min-w-0 py-2.5 font-mono text-caption wrap-anywhere text-ink",
            result === "failed" && "invisible",
          )}
        >
          {/* Firefox may break a line after a slash, which splits a package name
              in two. A word breaks inside itself only if it is wider than the
              pill. */}
          {command.split(" ").map((word, i) => (
            <Fragment key={i}>
              {i > 0 && " "}
              <span className="inline-block max-w-full">{word}</span>
            </Fragment>
          ))}
        </code>
        {result === "failed" ? (
          <span
            aria-hidden="true"
            className="col-start-1 row-start-1 text-caption text-danger"
          >
            Copy failed
          </span>
        ) : null}
      </span>
      <button
        aria-label={label}
        className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-pill text-muted transition-colors duration-150 hover:bg-surface-hover hover:text-ink"
        onClick={copy}
        type="button"
      >
        {result === "copied" ? <CheckIcon size={18} /> : <CopyIcon size={18} />}
      </button>
      <span className="sr-only" role="status">
        {result === "copied" ? "Copied" : result ? "Copy failed" : ""}
      </span>
    </div>
  );
}
