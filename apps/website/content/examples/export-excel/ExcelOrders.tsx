"use client";

import { useMemo, useRef, useState } from "react";
import { PretableButton, PretableSurface } from "@pretable/react";
import {
  createExcelExport,
  ExcelExportButton,
  type ExcelCommand,
  type ExcelScope,
} from "@pretable/react/excel";

import { createExportScope, pivot } from "./access";
import { columns, orders, withMissing } from "./orders";
import styles from "./orders.module.css";

// [!focus:start]
function ordersExport(scope: ExcelScope) {
  return createExcelExport({
    sourceId: "orders",
    reportName: "orders",
    scope,
    createWorker: () =>
      new Worker(new URL("@pretable/react/excel-worker", import.meta.url), {
        type: "module",
      }),
  });
}
// [!focus:end]

export function ExcelOrders({ scope }: { scope?: ExcelScope }) {
  const grid = useRef<ExcelCommand | null>(null);
  const excelExport = useMemo(
    () => ordersExport(scope ?? createExportScope()),
    [scope],
  );
  const [missing, setMissing] = useState(false);

  return (
    <div>
      <div className={styles.toolbar}>
        <PretableButton onClick={() => setMissing(!missing)}>
          {missing ? "Remove fifth order" : "Add missing amount"}
        </PretableButton>
        <ExcelExportButton gridRef={grid} />
      </div>
      <PretableSurface
        ariaLabel="Orders"
        rows={missing ? withMissing : orders}
        columns={columns}
        locale="en-US"
        pivot={pivot}
        toolPanel={false}
        excelExport={excelExport}
        onGridReady={(handle) => {
          grid.current = handle;
        }}
        viewportHeight={292}
      />
    </div>
  );
}
