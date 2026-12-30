"use client";

import { PretableSurface } from "@pretable/react";
import { useMemo, useState } from "react";

import { Button } from "../ui/Button";
import { DemoStage } from "../ui/Panel";
import { LAYOUT_ROWS, makeLayoutColumns } from "./columnLayoutData";
import { SHOWCASE_GRID_HEIGHT, SHOWCASE_STAGE_HEIGHT } from "./stage";
import { useInView } from "./useInView";

export function ColumnLayoutGrid() {
  const [mountRef, inView] = useInView<HTMLDivElement>();
  const [resetKey, setResetKey] = useState(0);
  return (
    <div className="min-w-0" ref={mountRef}>
      <DemoStage height={SHOWCASE_STAGE_HEIGHT}>
        {inView ? <LayoutSurface key={resetKey} /> : null}
      </DemoStage>
      <div className="mt-3 flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-caption text-muted">
          Drag a column edge to resize, or a header to reorder.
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
  // Two pinned columns are wider than a phone, so a phone pins only the first.
  // Read once: this only ever mounts in the browser.
  const [compact] = useState(
    () => window.matchMedia?.("(max-width: 767px)").matches ?? false,
  );
  const columns = useMemo(() => makeLayoutColumns({ compact }), [compact]);
  return (
    <PretableSurface
      ariaLabel="Resizable, reorderable columns"
      columns={columns}
      getRowId={(row) => row.id}
      rows={LAYOUT_ROWS}
      toolPanel={false}
      viewportHeight={SHOWCASE_GRID_HEIGHT}
    />
  );
}
