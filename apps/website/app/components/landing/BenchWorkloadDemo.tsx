"use client";

import {
  createScenarioDataset,
  type ScenarioRow,
} from "@pretable-internal/scenario-data";
import { PretableSurface, type PretableColumn } from "@pretable/react";
import { useMemo } from "react";

import { useInView } from "../showcase/useInView";
import { DemoStage, Panel } from "../ui";

const STAGE_HEIGHT = 440;

const rowId = (row: ScenarioRow) => String(row.id);

/** Keeps the pinned column from covering a phone-sized stage. */
const PINNED_MAX_ON_PHONE = 136;

function Workload() {
  const { columns, rows } = useMemo(() => {
    // Mounts in the browser only, once in view.
    const phone = window.innerWidth < 768;
    const dataset = createScenarioDataset("S2", { scale: "hypothesis" });
    return {
      rows: dataset.rows,
      columns: dataset.columns.map(
        ({
          id,
          header,
          wrap,
          widthPx,
          pinned,
        }): PretableColumn<ScenarioRow> => ({
          id,
          header,
          wrap,
          widthPx:
            phone && pinned && widthPx
              ? Math.min(widthPx, PINNED_MAX_ON_PHONE)
              : widthPx,
          pinned,
          value: (row) => row[id],
        }),
      ),
    };
  }, []);

  return (
    <PretableSurface
      ariaLabel="The benchmark table, 3,000 rows by 40 columns"
      columns={columns}
      getRowId={rowId}
      rows={rows}
      toolPanel={false}
      viewportHeight={STAGE_HEIGHT - 2}
    />
  );
}

/** The dataset behind the measured table on /compare, built in the browser. */
export function BenchWorkloadDemo() {
  const [ref, inView] = useInView<HTMLDivElement>();
  return (
    <Panel
      toolbar={
        <p className="px-2 pt-2 pb-1 text-caption text-secondary md:px-1 md:py-0">
          The table we benchmark: 3,000 rows and 40 columns, three of them
          wrapped. Scroll it.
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
