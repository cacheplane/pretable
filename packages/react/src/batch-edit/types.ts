import type { PretableRowId } from "@pretable/core";

/** Permission to display and edit direct scalar fields across complete local data. @public */
export interface PretableBatchEdit<
  Id extends PretableRowId = PretableRowId,
  ColumnId extends string = string,
> {
  readonly coverage: "complete";
  /** Match the history controller's dataset identity. */
  readonly owner: string | number;
  /** Advance before permissions or value semantics change. */
  readonly generation: number;
  readonly columnIds: readonly ColumnId[];
  /** Stable, authorized label for review, including filtered rows. */
  readonly rowLabel: (id: Id) => string;
}

/** Immutable batch status. Proposed values remain private to the surface. @public */
export interface PretableBatchEditState {
  readonly phase: "idle" | "editing" | "review" | "checking" | "publishing";
  readonly draftCount: number;
  readonly hiddenCount: number;
  readonly issueCount: number;
  readonly dirty: boolean;
}

/** Surface-local controls. A stale handle cannot act on a replacement grid. @public */
export interface PretableBatchEditHandle<
  Id extends PretableRowId = PretableRowId,
  ColumnId extends string = string,
> {
  subscribe(listener: () => void): () => void;
  getSnapshot(): PretableBatchEditState;
  start(): boolean;
  review(open?: boolean): boolean;
  /** Resolves true once confirmed. A hidden change can require a second call after review. */
  save(): Promise<boolean>;
  cancel(): boolean;
  discard(): boolean;
  revert(rowId: Id, columnId: ColumnId): boolean;
}

/** Localized session actions, explanations, accessible names and feedback. @public */
export interface PretableBatchEditLabel {
  readonly part:
    | "start"
    | "done"
    | "review"
    | "close"
    | "discard"
    | "confirm"
    | "keep"
    | "question"
    | "save"
    | "saveAll"
    | "cancel"
    | "checking"
    | "publishing"
    | "heading"
    | "panel"
    | "hidden"
    | "hint"
    | "saved"
    | "draft"
    | "savedOnly"
    | "output"
    | "before"
    | "after"
    | "intro"
    | "copied"
    | "staged"
    | "committed"
    | "discarded"
    | "revert"
    | "useCurrent"
    | "reapply"
    | "current"
    | "filtered"
    | "column"
    | "group"
    | "absent"
    | "empty"
    | "null"
    | "true"
    | "false"
    | "invalid"
    | "locked"
    | "limit"
    | "conflict"
    | "missing"
    | "cancelled"
    | "stale"
    | "error"
    | "unavailable"
    | "finish"
    | "editing"
    | "columnOrdinal"
    | "entry";
  readonly count?: number;
  readonly formattedCount?: string;
  readonly value?: string;
  readonly defaultLabel?: string;
}
