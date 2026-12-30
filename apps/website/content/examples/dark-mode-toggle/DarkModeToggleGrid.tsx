"use client";

import { useState } from "react";

import { PretableSurface } from "@pretable/react";

import { columns } from "./columns";
import { tasks, type Task } from "./data";

const VIEWPORT_HEIGHT = 220;

export function DarkModeToggleGrid() {
  const [dark, setDark] = useState(false);

  return (
    <div>
      <button
        onClick={() => setDark((value) => !value)}
        style={{ marginBottom: 8 }}
        type="button"
      >
        Switch to {dark ? "light" : "dark"}
      </button>
      <div
        data-theme={dark ? "dark" : undefined}
        style={{
          background: "var(--pretable-bg-toolbar)",
          borderRadius: 12,
          padding: 12,
        }}
      >
        <PretableSurface<Task>
          ariaLabel="Tasks"
          columns={columns}
          getRowId={(row) => row.id}
          rows={tasks}
          viewportHeight={VIEWPORT_HEIGHT}
        />
      </div>
    </div>
  );
}
