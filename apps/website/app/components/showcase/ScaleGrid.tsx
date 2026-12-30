"use client";

import { PretableSurface } from "@pretable/react";
import { useMemo } from "react";

import { DemoStage } from "../ui/Panel";
import { makeScaleColumns, makeScaleRows, TOTAL_CELLS } from "./scaleData";
import { SHOWCASE_GRID_HEIGHT, SHOWCASE_STAGE_HEIGHT } from "./stage";
import { useInView } from "./useInView";
import { useRenderedCellCount } from "./useRenderedCellCount";

export function ScaleGrid() {
  const [mountRef, inView] = useInView<HTMLDivElement>();
  const { ref, count } = useRenderedCellCount(inView);
  return (
    <div className="min-w-0" ref={mountRef}>
      <DemoStage height={SHOWCASE_STAGE_HEIGHT}>
        <div className="h-full" ref={ref}>
          {inView ? <ScaleSurface /> : null}
        </div>
      </DemoStage>
      <p
        className="mt-3 flex min-h-11 items-center text-caption text-muted tabular-nums"
        data-testid="scale-counter"
      >
        <span>
          <strong className="font-semibold text-ink">
            {TOTAL_CELLS.toLocaleString("en-US")}
          </strong>{" "}
          cells in the model,{" "}
          <strong
            className="font-semibold text-ink"
            data-testid="scale-dom-count"
          >
            {count.toLocaleString("en-US")}
          </strong>{" "}
          in the page right now
        </span>
      </p>
    </div>
  );
}

function ScaleSurface() {
  const rows = useMemo(() => makeScaleRows(), []);
  const columns = useMemo(() => makeScaleColumns(), []);
  return (
    <PretableSurface
      ariaLabel="Virtualized 2,500 by 500 grid"
      columns={columns}
      getRowId={(row) => row.i}
      rows={rows}
      toolPanel={false}
      viewportHeight={SHOWCASE_GRID_HEIGHT}
    />
  );
}
