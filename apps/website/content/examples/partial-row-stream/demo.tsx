"use client";

import { useState } from "react";

import { PartialRowGrid } from "./PartialRowGrid";

const prefersReducedMotion = () =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

export default function Demo() {
  const [run, setRun] = useState(() => ({
    id: 0,
    instant: prefersReducedMotion(),
  }));
  const [state, setState] = useState<"playing" | "paused" | "done">("playing");

  return (
    <div>
      <button
        onClick={() => {
          if (state === "done") setRun({ id: run.id + 1, instant: false });
          setState(state === "playing" ? "paused" : "playing");
        }}
        style={{ marginBottom: 8 }}
        type="button"
      >
        {{ playing: "Pause", paused: "Resume", done: "Play again" }[state]}
      </button>
      <PartialRowGrid
        instant={run.instant}
        key={run.id}
        onDone={() => setState("done")}
        paused={state === "paused"}
      />
    </div>
  );
}
