import {
  createElement,
  type ButtonHTMLAttributes,
  type ReactElement,
} from "react";
import type { ExcelCommand } from "./bridge";

/** Bind the handle received by onGridReady. Supply children to translate the label. @public */
export interface ExcelExportButtonProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "type" | "onClick"
> {
  readonly gridRef: { readonly current: ExcelCommand | null };
}

/** A toolbar action for an Excel-enabled grid. @public */
export function ExcelExportButton({
  gridRef,
  children = "Export Excel",
  ...props
}: ExcelExportButtonProps): ReactElement {
  return (
    <button
      {...props}
      type="button"
      data-pretable-excel-button=""
      aria-haspopup="dialog"
      // Moving focus before click can commit a draft before the command
      // has a chance to reject a busy grid.
      onPointerDown={(event) => {
        event.preventDefault();
        props.onPointerDown?.(event);
      }}
      onMouseDown={(event) => {
        event.preventDefault();
        props.onMouseDown?.(event);
      }}
      onClick={(event) => gridRef.current?.openExcelExport(event.currentTarget)}
    >
      <svg
        aria-hidden="true"
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M8 2v8m-3-3 3 3 3-3M2 10v3a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-3" />
      </svg>
      {children}
    </button>
  );
}
