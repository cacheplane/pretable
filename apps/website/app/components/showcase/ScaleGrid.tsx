"use client";

import { PretableSurface } from "@pretable/react";
import { useMemo } from "react";

import { cx } from "../ui/cx";
import { DemoStage } from "../ui/Panel";
import { makeScaleColumns, makeScaleRows, TOTAL_CELLS } from "./scaleData";
import { GridPlaceholder } from "./GridPlaceholder";
import {
  MOUNT_AHEAD,
  SHOWCASE_GRID_HEIGHT,
  SHOWCASE_STAGE_HEIGHT,
  STAGE_FOOTER,
} from "./stage";
import { useInView } from "./useInView";
import { useRenderedCellCount } from "./useRenderedCellCount";

export function ScaleGrid() {
  const [mountRef, inView] = useInView<HTMLDivElement>(MOUNT_AHEAD);
  const { ref, count } = useRenderedCellCount(inView);
  return (
    <div className="min-w-0" ref={mountRef}>
      <DemoStage height={SHOWCASE_STAGE_HEIGHT}>
        <div className="h-full" ref={ref}>
          {inView ? <ScaleSurface /> : <GridPlaceholder />}
        </div>
      </DemoStage>
      <p
        className={cx(STAGE_FOOTER, "text-caption text-muted tabular-nums")}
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
          in the page now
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
