import { createElement } from "react";
import { createExcelAdapter, type ExcelDialogProps } from "./adapter";
import type { PretableExcelExport } from "./bridge";
import type { ExcelOptions as ControllerOptions } from "./controller";
import { ExcelDialog } from "./dialog";
import { english, type ExcelMessages } from "./messages";

export { ExcelExportButton, type ExcelExportButtonProps } from "./button";
export type {
  ExcelCommand,
  ExcelOpenResult,
  PretableExcelExport,
} from "./bridge";
export type {
  ExcelProgress,
  ExcelReady,
  ExcelResult,
  ExcelDownload,
  ExcelJob,
} from "./controller";
export type {
  ExcelView,
  ExcelFormat,
  ExcelScopeSnapshot,
  ExcelScope,
  ExcelLabels,
  ExcelReason,
  ExcelNotices,
} from "./types";
export type { ExcelMessages } from "./messages";

/** Configuration for one or more surfaces sharing a permission source. @public */
export interface ExcelOptions extends ControllerOptions {
  readonly messages?: Partial<ExcelMessages>;
}

/** Create a stable opt-in adapter. Supply a new dedicated worker for each preparation. @public */
export function createExcelExport(options: ExcelOptions): PretableExcelExport {
  const messages = { ...english, ...options.messages };
  function Review(props: ExcelDialogProps) {
    return createElement(ExcelDialog, { ...props, messages });
  }
  return createExcelAdapter(options, Review, messages.downloadRequested);
}
