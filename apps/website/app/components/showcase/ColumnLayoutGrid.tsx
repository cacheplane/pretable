"use client";

import { type PretableColumn, PretableSurface } from "@pretable/react";
import { useCallback, useState } from "react";

import { Button } from "../ui/Button";
import { DemoStage } from "../ui/Panel";
import {
  LAYOUT_ROWS,
  type LayoutRow,
  makeLayoutColumns,
} from "./columnLayoutData";
import { GridPlaceholder } from "./GridPlaceholder";
import {
  MOUNT_AHEAD,
  SHOWCASE_GRID_HEIGHT,
  SHOWCASE_STAGE_HEIGHT,
  STAGE_FOOTER,
} from "./stage";
import { useInView } from "./useInView";

export function ColumnLayoutGrid() {
  const [mountRef, inView] = useInView<HTMLDivElement>(MOUNT_AHEAD);
  const [resetKey, setResetKey] = useState(0);
  return (
    <div className="min-w-0" ref={mountRef}>
      <DemoStage height={SHOWCASE_STAGE_HEIGHT}>
        {inView ? <LayoutSurface key={resetKey} /> : <GridPlaceholder />}
      </DemoStage>
      <div className={STAGE_FOOTER}>
        <p className="text-caption text-muted">
          {/* The grid has no resize edge for a finger. */}
          <span className="pointer-coarse:hidden">
            Drag a column edge to resize, or a header to reorder.
          </span>
          <span className="hidden pointer-coarse:inline">
            Drag a header to reorder.
          </span>
        </p>
        <Button
          data-testid="reset-layout"
          onClick={() => setResetKey((key) => key + 1)}
          variant="outline"
        >
          Reset layout
        </Button>
      </div>
    </div>
  );
}

function LayoutSurface() {
  // Read once, before the first paint: a column the reader has resized or moved
  // should not jump back because the window changed.
  const [columns, setColumns] = useState<PretableColumn<LayoutRow>[]>();
  const measure = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    setColumns(
      makeLayoutColumns({
        // Two pinned columns are wider than a phone, so a phone pins one.
        compact: window.matchMedia?.("(max-width: 767px)").matches ?? false,
        viewportWidth: el.clientWidth || undefined,
      }),
    );
  }, []);
  return (
    <div className="h-full" ref={measure}>
      {columns ? (
        <PretableSurface
          ariaLabel="Resizable, reorderable columns"
          columns={columns}
          getRowId={(row) => row.id}
          rows={LAYOUT_ROWS}
          toolPanel={false}
          viewportHeight={SHOWCASE_GRID_HEIGHT}
        />
      ) : null}
    </div>
  );
}
