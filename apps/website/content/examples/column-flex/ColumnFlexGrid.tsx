"use client";

import { PretableSurface } from "@pretable/react";

import { columns } from "./columns";
import { tickets, type Ticket } from "./data";

const VIEWPORT_HEIGHT = 260;

export function ColumnFlexGrid() {
  return (
    <div>
      <PretableSurface<Ticket>
        ariaLabel="Column flex"
        columns={columns}
        getRowId={(row) => row.id}
        rows={tickets}
        viewportHeight={VIEWPORT_HEIGHT}
      />
    </div>
  );
}
