"use client";

import {
  PretableBadge,
  PretableStatus,
  PretableSurface,
  type PretableBadgeTone,
  type PretableStatusTone,
} from "@pretable/react";

import { columns } from "./columns";
import { tickets, type Ticket } from "./data";

const VIEWPORT_HEIGHT = 260;

const PRIORITY_TONE: Record<Ticket["priority"], PretableBadgeTone | undefined> =
  {
    high: "negative",
    medium: "warning",
    low: undefined,
  };

const STATUS_TONE: Record<Ticket["status"], PretableStatusTone> = {
  open: "info",
  "in-progress": "warning",
  resolved: "positive",
};

export function TicketGrid() {
  return (
    <div>
      <PretableSurface<Ticket>
        ariaLabel="Support tickets"
        columns={columns}
        getRowId={(row) => row.id}
        renderBodyCell={({ row, column, formattedValue }) => {
          if (column.id === "priority") {
            return (
              <PretableBadge tone={PRIORITY_TONE[row.priority]}>
                {row.priority}
              </PretableBadge>
            );
          }
          if (column.id === "status") {
            return (
              <PretableStatus tone={STATUS_TONE[row.status]}>
                {row.status}
              </PretableStatus>
            );
          }
          return formattedValue;
        }}
        renderHeaderCell={({ label }) => <strong>{label}</strong>}
        rows={tickets}
        viewportHeight={VIEWPORT_HEIGHT}
      />
    </div>
  );
}
