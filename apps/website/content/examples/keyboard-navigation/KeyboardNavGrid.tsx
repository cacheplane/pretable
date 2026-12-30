"use client";

import { useState } from "react";

import { PretableSurface } from "@pretable/react";

import { columns } from "./columns";
import { trades, type Trade } from "./data";

const VIEWPORT_HEIGHT = 320;
const IDLE_FOCUS =
  "No cell focused yet. Click a cell, then try the keys below.";

export function KeyboardNavGrid() {
  // The reveal math this demo illustrates lives inside <PretableSurface> and
  // is not something the demo drives — focus is left uncontrolled here.
  // onFocusChange only reads the address back out so keystrokes can be
  // correlated with what moved, the same "echo the state a gesture changed"
  // pattern as column-layout and async-cell-editing.
  const [focusAddress, setFocusAddress] = useState(IDLE_FOCUS);

  return (
    <div>
      <PretableSurface<Trade>
        ariaLabel="Trade blotter"
        columns={columns}
        getRowId={(row) => row.id}
        rows={trades}
        viewportHeight={VIEWPORT_HEIGHT}
        onFocusChange={({ ref, columnId }) => {
          if (ref === null || columnId === null) {
            setFocusAddress(IDLE_FOCUS);
            return;
          }
          // Three kinds, not two. `{kind: "header"}` is where the cursor sits
          // after ArrowUp off the first row — the header joined the grid's
          // roving-tabindex model, so it is an address like any other and has
          // no row id to print.
          if (ref.kind === "header") {
            setFocusAddress(`header, column ${columnId}`);
            return;
          }
          const rowId = ref.kind === "data" ? ref.rowId : ref.groupId;
          setFocusAddress(`row ${rowId}, column ${columnId}`);
        }}
      />
      <p style={{ margin: "8px 0 0" }}>
        Focus: <code>{focusAddress}</code>
      </p>
    </div>
  );
}
