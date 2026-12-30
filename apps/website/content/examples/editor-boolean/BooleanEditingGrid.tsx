"use client";

import { useState } from "react";
import { PretableSurface, type PretableColumn } from "@pretable/react";

interface Row {
  id: string;
  done: boolean;
}

const columns: PretableColumn<Row>[] = [
  {
    id: "done",
    header: "Done",
    type: "boolean",
    editable: true,
    flex: 1,
    minWidthPx: 240,
  },
];

export function BooleanEditingGrid() {
  const [rows, setRows] = useState<Row[]>([{ id: "task-1", done: false }]);

  return (
    <div>
      <PretableSurface
        ariaLabel="Task completion editing"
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
        aria-label="Saved completion"
        style={{ margin: "12px 0 0", overflowWrap: "anywhere" }}
      >
        Saved value: <code>{JSON.stringify(rows[0]?.done)}</code>
      </p>
    </div>
  );
}
