"use client";

import { useState } from "react";
import { PretableSurface, type PretableColumn } from "@pretable/react";

interface Row {
  id: string;
  title: string;
}

const columns: PretableColumn<Row>[] = [
  {
    id: "title",
    header: "Task title",
    type: "text",
    editable: true,
    flex: 1,
    minWidthPx: 240,
  },
];

export function TextEditingGrid() {
  const [rows, setRows] = useState<Row[]>([
    { id: "task-1", title: "Review launch checklist" },
  ]);

  return (
    <div>
      <PretableSurface
        ariaLabel="Task title editing"
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        viewportHeight={150}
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
        aria-label="Saved task title"
        style={{ margin: "12px 0 0", overflowWrap: "anywhere" }}
      >
        Saved value: <code>{JSON.stringify(rows[0]?.title)}</code>
      </p>
    </div>
  );
}
