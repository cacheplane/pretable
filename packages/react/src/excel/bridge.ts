import type { ComponentType, MutableRefObject } from "react";
import type { LocalRejectedWritesStore } from "../local-rejected-writes";
import type { ExcelSource } from "./types";

/** Result of opening the current surface's Excel review. @public */
export type ExcelOpenResult = "opened" | "already-open" | "unavailable";

/** The trigger may be supplied explicitly for focus restoration. @public */
export interface ExcelCommand {
  readonly openExcelExport: (trigger?: HTMLElement) => ExcelOpenResult;
}

/** Opaque opt-in adapter created by @pretable/react/excel. @public */
export interface PretableExcelExport {
  /** @internal */
  readonly ɵReview: ComponentType<{ surface: unknown }>;
}

interface Observable {
  subscribe(listener: () => void): () => void;
}

export interface ExcelSlot {
  session?: Observable & {
    getSnapshot(): { readonly phase: string };
    open: ExcelCommand["openExcelExport"];
    refresh(): void;
  };
  paste?: number;
  writes?: Set<number>;
}

// Keep all imports type-only. The optional component binds its session in a
// layout effect. Rendering a surface never captures a grant or creates a job.
export interface ExcelSurface<TRow extends object = object> extends Omit<
  ExcelSource<TRow>,
  "model" | "layout" | "sourceId" | "hideGroupedColumns"
> {
  readonly model: ExcelSource<TRow>["model"] &
    Observable & {
      ɵsubscribeColumnSources?(listener: () => void): () => void;
    };
  readonly grid: Observable & {
    getState(): {
      readonly columnLayout: ExcelSource<TRow>["layout"];
      readonly hideGroupedColumns?: boolean;
      readonly editing: unknown;
    };
  };
  readonly history?: Observable & {
    getSnapshot(): { readonly pending?: string };
  };
  readonly faults?: Pick<LocalRejectedWritesStore, "subscribe" | "getSnapshot">;
  readonly readPivot?: () => {
    readonly active?: boolean;
    readonly report?: ExcelSource["report"];
    readonly authority?: ExcelSource["authority"];
    readonly pending?: string;
  };
  readonly pivotScope?: Observable;
  readonly savedLabel?: string;
  readonly dirty?: boolean;
  readonly slot?: MutableRefObject<ExcelSlot>;
  readonly viewport?: { readonly current: HTMLElement | null };
  readonly modal?: boolean;
}
