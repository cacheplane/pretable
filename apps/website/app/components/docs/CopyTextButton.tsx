"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "../ui/Button";
import { cx } from "../ui/cx";
import { CheckIcon, CopyIcon } from "../ui/icons";

type State = "idle" | "copied" | "failed";

/**
 * A button that copies text and says whether it worked. The label keeps its
 * space while the result shows, so nothing beside the button moves.
 */
export function CopyTextButton({
  label,
  getText,
}: {
  label: string;
  getText: () => string | Promise<string>;
}) {
  const [state, setState] = useState<State>("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const onClick = async () => {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(await getText());
      setState("copied");
    } catch {
      setState("failed");
    }
    timer.current = setTimeout(() => setState("idle"), 2000);
  };

  const result = { idle: "", copied: "Copied", failed: "Copy failed" }[state];
  return (
    <>
      <Button onClick={onClick} variant="secondary">
        {state === "copied" ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
        <span className="grid *:col-start-1 *:row-start-1 *:text-left">
          <span className={cx(result && "invisible")}>{label}</span>
          <span>{result}</span>
        </span>
      </Button>
      {/* Beside the button: what is inside one is only its name, so a live
          region there may never be announced. */}
      <span className="sr-only" role="status">
        {result}
      </span>
    </>
  );
}
