"use client";

import { PretableSurface, type PretableColumn } from "@pretable/react";
import { useRef } from "react";

import { useLaidOut } from "../components/landing/usePlayback";
import { useStageHeight } from "../components/landing/useStageHeight";
import { DemoStage } from "../components/ui";

interface Run extends Record<string, unknown> {
  id: string;
  agent: string;
  status: string;
  summary: string;
}

const COLUMNS: PretableColumn<Run>[] = [
  { id: "agent", header: "Agent", value: (row) => row.agent, widthPx: 112 },
  {
    id: "summary",
    header: "Summary",
    value: (row) => row.summary,
    flex: 1,
    minWidthPx: 220,
    wrap: true,
  },
  { id: "status", header: "Status", value: (row) => row.status, widthPx: 104 },
];

const ROWS: Run[] = [
  {
    id: "1",
    agent: "Reconciler",
    status: "Running",
    summary:
      "Matching 412 invoices against the March ledger. Three suppliers changed their reference format, so those rows wait for review.",
  },
  {
    id: "2",
    agent: "Triage",
    status: "Done",
    summary: "Labeled 58 tickets and assigned 12 to the billing queue.",
  },
  {
    id: "3",
    agent: "Forecast",
    status: "Waiting",
    summary: "Needs approval before it rewrites the Q2 numbers.",
  },
];

/** The header and three rows, with nothing left over. */
const STAGE_HEIGHT = { base: 342, md: 218 };

const WITHOUT_TEXT = ROWS.map((row) => ({ ...row, summary: "" }));

/** A demo stage with a small grid on it. */
export function SampleGrid() {
  const ref = useRef<HTMLDivElement>(null);
  const viewportHeight = useStageHeight(ref, STAGE_HEIGHT.base - 2);
  const laidOut = useLaidOut();
  return (
    <DemoStage height={STAGE_HEIGHT}>
      <div className="h-full" ref={ref}>
        <PretableSurface
          ariaLabel="Agent runs"
          columns={COLUMNS}
          getRowId={(row) => row.id}
          rows={laidOut ? ROWS : WITHOUT_TEXT}
          toolPanel={false}
          viewportHeight={viewportHeight}
        />
      </div>
    </DemoStage>
  );
}
