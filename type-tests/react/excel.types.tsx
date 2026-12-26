import { createColumnHelper } from "@pretable/core";
import {
  Pretable,
  PretableSurface,
  type ExcelCommand,
  type ExcelOpenResult,
  type PretableExcelExport,
} from "@pretable/react";
import {
  createExcelExport,
  ExcelExportButton,
  type ExcelOptions,
  type ExcelScope,
  type ExcelResult,
} from "@pretable/react/excel";
import type {} from "@pretable/react/excel-worker";

declare const scope: ExcelScope;
const gridRef: { current: ExcelCommand | null } = { current: null };
const excelExport: PretableExcelExport = createExcelExport({
  sourceId: "orders",
  scope,
  createWorker: () =>
    new Worker(new URL("@pretable/react/excel-worker", import.meta.url), {
      type: "module",
    }),
  messages: { prepare: "Prepare" },
  onJob(job) {
    <button onClick={(event) => void job.download(event.nativeEvent)} />;
    // @ts-expect-error Download requires a fresh native user action.
    void job.download();
    const finished: Promise<ExcelResult> = job.finished;
    void finished.then((result) => {
      // @ts-expect-error A completed result cannot expose bytes.
      void result.blob;
    });
  },
  deliver(blob, filename, meta) {
    blob.slice(0, meta.size, filename);
  },
});
const rows = [{ id: 1, name: "West" }];
const columns = [
  createColumnHelper<(typeof rows)[number]>().accessor("name", {
    type: "text",
  }),
] as const;
const props = { ariaLabel: "Orders", rows, columns, excelExport };
<PretableSurface
  {...props}
  viewportHeight={160}
  onGridReady={(grid) => {
    gridRef.current = grid;
  }}
/>;
<Pretable {...props} />;
<ExcelExportButton gridRef={gridRef}>Exporter</ExcelExportButton>;
export const open = (): ExcelOpenResult | undefined =>
  gridRef.current?.openExcelExport();
// @ts-expect-error A worker factory is mandatory.
export const incomplete: ExcelOptions = { scope, sourceId: "orders" };
// @ts-expect-error The default entry does not expose workbook code.
import { createExcelExport as fromRoot } from "@pretable/react";
void fromRoot;
