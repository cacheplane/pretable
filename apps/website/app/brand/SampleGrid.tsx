"use client";

import { PretableSurface, type PretableColumn } from "@pretable/react";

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
    summary: "Labelled 58 tickets and assigned 12 to the billing queue.",
  },
  {
    id: "3",
    agent: "Forecast",
    status: "Waiting",
    summary: "Needs approval before it rewrites the Q2 numbers.",
  },
];

export function SampleGrid() {
  return (
    <PretableSurface
      ariaLabel="Agent runs"
      columns={COLUMNS}
      getRowId={(row) => row.id}
      rows={ROWS}
      toolPanel={false}
      viewportHeight={318}
    />
  );
}
