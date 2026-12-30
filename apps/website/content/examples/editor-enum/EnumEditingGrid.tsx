"use client";

import { useState } from "react";
import { PretableSurface, type PretableColumn } from "@pretable/react";

interface Row {
  id: string;
  status: "queued" | "in_progress" | "done" | null;
}

const columns: PretableColumn<Row>[] = [
  {
    id: "status",
    header: "Status",
    type: "enum",
    options: [
      { value: "queued", label: "Queued" },
      { value: "in_progress", label: "In progress" },
      { value: "done", label: "Done" },
    ],
    editable: true,
    flex: 1,
    minWidthPx: 240,
  },
];

export function EnumEditingGrid() {
  const [rows, setRows] = useState<Row[]>([{ id: "task-1", status: "queued" }]);

  return (
    <div>
      <PretableSurface
        ariaLabel="Task status editing"
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        viewportHeight={220}
        toolPanel={false}
        onRowChange={({ rowId, row }) => {
          setRows((previous) =>
            previous.map((candidate) =>
              candidate.id === rowId ? row : candidate,
            ),
          );
        }}
      />
      <p
        role="status"
        aria-label="Saved task status"
        style={{ margin: "12px 0 0", overflowWrap: "anywhere" }}
      >
        Saved value: <code>{JSON.stringify(rows[0]?.status)}</code>
      </p>
    </div>
  );
}
