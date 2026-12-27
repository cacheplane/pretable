import { createColumnHelper } from "@pretable/core";
import {
  Pretable,
  PretableBadge,
  PretableOverlayProvider,
  PretableSelect,
  PretableTextarea,
  type ExcelCommand,
  type PretableLocale,
  type PretableSelectOption,
} from "@pretable/react";
import {
  createExcelExport,
  ExcelExportButton,
  type ExcelScope,
} from "@pretable/react/excel";
import type {} from "@pretable/react/excel-worker";
import { createBatcher } from "@pretable/stream-adapter";
import { getDensityHeights } from "@pretable/ui";
import * as React from "react";

interface Person {
  id: string;
  name: string;
}

const column = createColumnHelper<Person>();
const columns = [
  column.accessor("name", { header: "Name", type: "text" }),
] as const;
const rows = [{ id: "1", name: "Ada" }] as const satisfies readonly Person[];
const locale: PretableLocale = ["en-US"];

const choices: readonly PretableSelectOption[] = [
  { value: "one", label: "One" },
  { value: "two", label: <strong>Two</strong>, textValue: "Two" },
];

export const publicValues = [createBatcher, getDensityHeights, locale] as const;

declare const scope: ExcelScope;
const excelExport = createExcelExport({
  sourceId: "people",
  scope,
  createWorker: () => new Worker("/excel-worker.mjs", { type: "module" }),
});

export function CompatibilityGrid() {
  const gridRef = React.useRef<ExcelCommand | null>(null);
  return (
    <PretableOverlayProvider container={null}>
      <PretableBadge tone="positive">Ready</PretableBadge>
      <PretableSelect
        aria-label="Choice"
        options={choices}
        value="one"
        onChange={() => {}}
      />
      <PretableTextarea aria-label="Notes" defaultValue="Ready" />
      <ExcelExportButton gridRef={gridRef} />
      <Pretable
        ariaLabel="People"
        columns={columns}
        getRowId={(row) => row.id}
        locale={locale}
        find={{
          coverage: "complete",
          columns: [{ id: "name", source: "display" }],
          generation: 1,
        }}
        selectionStatistics={{
          coverage: "complete",
          columns: ["name"],
          generation: 1,
        }}
        rows={rows}
        excelExport={excelExport}
        onGridReady={(grid) => {
          gridRef.current = grid;
        }}
      />
    </PretableOverlayProvider>
  );
}
