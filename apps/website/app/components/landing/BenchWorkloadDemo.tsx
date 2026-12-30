"use client";

import type { ScenarioRow } from "@pretable-internal/scenario-data";
import { PretableSurface } from "@pretable/react";
import { useMemo } from "react";

import { useInView } from "../showcase/useInView";
import { DemoStage, Panel } from "../ui";
import { createWorkload } from "./benchWorkload";

const STAGE_HEIGHT = 440;

const rowId = (row: ScenarioRow) => String(row.id);

/** Keeps the pinned column from covering a phone-sized stage. */
const PINNED_MAX_ON_PHONE = 136;

function Workload() {
  // Mounts in the browser only, once in view.
  const { columns, rows } = useMemo(
    () =>
      createWorkload({
        maxPinnedPx: window.innerWidth < 768 ? PINNED_MAX_ON_PHONE : undefined,
      }),
    [],
  );

  return (
    <PretableSurface
      ariaLabel="A support queue, 3,000 rows by 40 columns"
      columns={columns}
      getRowId={rowId}
      rows={rows}
      toolPanel={false}
      viewportHeight={STAGE_HEIGHT - 2}
    />
  );
}

/** A readable stand-in for the benchmark table, built in the browser. */
export function BenchWorkloadDemo() {
  const [ref, inView] = useInView<HTMLDivElement>();
  return (
    <Panel
      toolbar={
        <p className="px-2 pt-2 pb-1 text-caption text-secondary md:px-1 md:py-0">
          A sample support queue, the size and shape of our benchmark table:
          3,000 rows and 40 columns, three of them wrapped. Scroll it.
        </p>
      }
    >
      <DemoStage height={{ base: STAGE_HEIGHT }}>
        <div className="h-full" ref={ref}>
          {inView ? <Workload /> : null}
        </div>
      </DemoStage>
    </Panel>
  );
}
