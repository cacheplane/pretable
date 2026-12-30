"use client";

import { PretableSurface } from "@pretable/react";

import "./brand.css";

import { columns } from "./columns";
import { shipments, type Shipment } from "./data";

const VIEWPORT_HEIGHT = 220;

export function CustomThemeGrid() {
  return (
    <div>
      <div className="custom-theme-demo">
        <PretableSurface<Shipment>
          ariaLabel="Shipments"
          columns={columns}
          getRowId={(row) => row.id}
          rows={shipments}
          viewportHeight={VIEWPORT_HEIGHT}
        />
      </div>
    </div>
  );
}
