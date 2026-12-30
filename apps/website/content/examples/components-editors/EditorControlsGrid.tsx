"use client";

import { useState } from "react";
import { PretableSurface, type PretableColumn } from "@pretable/react";

import { AppIconButton, AppTextarea, AppTextInput } from "./EditorControls";
import "./editor-controls.css";

interface Item {
  id: string;
  name: string;
  quantity: number | null;
  notes: string;
}

const initialRows: Item[] = [
  {
    id: "notebook",
    name: "Notebook",
    quantity: 4,
    notes: "Dot grid\nRecycled paper",
  },
  { id: "pencil", name: "Pencil", quantity: 12, notes: "Pack of twelve" },
  { id: "folder", name: "Folder", quantity: 6, notes: "For project notes" },
];

const columns: PretableColumn<Item>[] = [
  { id: "name", header: "Name", editable: true, widthPx: 170 },
  {
    id: "quantity",
    header: "Quantity",
    type: "number",
    editable: true,
    widthPx: 150,
  },
  {
    id: "notes",
    header: "Notes",
    editable: true,
    wrap: true,
    flex: 1,
    minWidthPx: 270,
  },
];

export function EditorControlsGrid() {
  const [rows, setRows] = useState(initialRows);
  const [status, setStatus] = useState(
    "Ready to edit. Saves take about 800ms.",
  );

  return (
    <div>
      <PretableSurface
        ariaLabel="Inventory with custom editors"
        rows={rows}
        columns={columns}
        getRowId={(row) => row.id}
        viewportHeight={230}
        components={{
          TextInput: AppTextInput,
          Textarea: AppTextarea,
          IconButton: AppIconButton,
        }}
        onRowChange={async ({ rowId, columnId, value, row }) => {
          setStatus(`Saving ${columnId}…`);
          await new Promise<void>((resolve) => setTimeout(resolve, 800));
          if (
            columnId === "quantity" &&
            typeof value === "number" &&
            value < 0
          ) {
            setStatus(
              "Quantity rejected. Correct it and press Enter to retry.",
            );
            throw new Error("Quantity must be zero or greater");
          }
          setRows((current) =>
            current.map((item) => (item.id === rowId ? row : item)),
          );
          setStatus(`Saved ${columnId}.`);
        }}
      />
      <p role="status" style={{ margin: "8px 0 0" }}>
        {status}
      </p>
    </div>
  );
}
