import type { PretableRowId } from "../column-types";

/** @public */
export type PretableHistoryDirection = "edit" | "paste" | "undo" | "redo";

/** An absent key is distinct from an own property containing undefined. @public */
export type PretableHistoryState =
  | { readonly present: false }
  | {
      readonly present: true;
      readonly value: string | number | bigint | boolean | undefined | null;
    };

/** An ordered transition, including every column that addressed this key. @public */
export interface PretableHistoryField<Id extends PretableRowId> {
  readonly rowId: Id;
  readonly key: string;
  readonly columnIds: readonly string[];
  readonly before: PretableHistoryState;
  readonly after: PretableHistoryState;
}

/** Value-free summary for labels and feedback. Counts refer to cells. @public */
export interface PretableHistoryLabel {
  readonly gesture: "edit" | "paste";
  readonly accepted: number;
  readonly rejected: number;
  readonly clipped: number;
}

/** Values are always in write order, including on undo. @public */
export interface PretableHistoryProposal<
  Id extends PretableRowId,
> extends PretableHistoryLabel {
  readonly owner: string | number;
  readonly commandId: number;
  readonly requestId: number;
  readonly direction: PretableHistoryDirection;
  readonly fields: readonly PretableHistoryField<Id>[];
}

/** Prepared replacements for the authoritative store. @public */
export interface PretableHistoryBatch<
  Row extends object,
  Id extends PretableRowId,
> {
  readonly policyGeneration: string | number | undefined;
  readonly proposal: PretableHistoryProposal<Id>;
  readonly rows: readonly {
    readonly rowId: Id;
    readonly version: unknown;
    readonly previousRow: Row;
    readonly row: Row;
  }[];
}

/** @public */
export interface PretableRowsHistoryOptions<
  Row extends object,
  Id extends PretableRowId,
> {
  /** Stable dataset generation. Replace the controller when this changes. */
  readonly owner: string | number;
  /** Authoritative lookup, including hidden rows. */
  readonly getRow: (id: Id) => Row | undefined;
  /** Defaults to immutable row identity. A custom token must change on every source row change. */
  readonly getVersion?: (row: Row, id: Id) => unknown;
  readonly getRowId: (row: Row) => Id;
  /** Owner-level authorization, including hidden rows and inverse deletions. */
  readonly policy:
    | "allow-all"
    | {
        readonly generation: () => string | number;
        readonly authorize: (
          proposal: PretableHistoryProposal<Id>,
        ) => boolean | Promise<boolean>;
      };
  /** Forward only. Return exactly the same fields in order, changing only after states. */
  readonly normalize?: (
    proposal: PretableHistoryProposal<Id>,
  ) =>
    | readonly PretableHistoryField<Id>[]
    | false
    | Promise<readonly PretableHistoryField<Id>[] | false>;
  /**
   * Optional synchronous hook. Call confirm exactly once during this callback.
   * Returning without confirmation refuses the request. A successful confirmation
   * is final even if the callback subsequently throws. Notify listeners only
   * after confirm returns true. Use normalize or policy.authorize for async work.
   */
  readonly write?: (
    proposal: PretableHistoryProposal<Id>,
    confirm: () => boolean,
  ) => undefined;
  /** Synchronously verify every previous row and swap all or none. Notify subscribers only after confirmation. */
  readonly compareAndSwap: (batch: PretableHistoryBatch<Row, Id>) => boolean;
}

/** @public */
export type PretableHistoryRefusal =
  | "busy"
  | "empty"
  | "conflict"
  | "refused"
  | "cancelled"
  | "disposed"
  | "unsupported"
  | "missing"
  | "stale"
  | "limit"
  | "error";

/** @public */
export type PretableHistoryResult =
  | (PretableHistoryLabel & {
      readonly status: "committed" | "noop";
      readonly direction: PretableHistoryDirection;
      readonly changedFields: number;
    })
  | (Partial<PretableHistoryLabel> & {
      readonly status: "refused";
      readonly reason: PretableHistoryRefusal;
    });

/** Stable, value-free external store snapshot. @public */
export interface PretableHistorySnapshot {
  /** Combined deterministic estimate for both stacks. */
  readonly retainedBytes: number;
  /** Lifetime number of oldest entries dropped to fit count or byte limits. */
  readonly evictions: number;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undoCount: number;
  readonly redoCount: number;
  readonly nextUndo?: PretableHistoryLabel;
  readonly nextRedo?: PretableHistoryLabel;
  readonly pending?: PretableHistoryDirection;
  readonly lastResult?: PretableHistoryResult & {
    /** Peak working reservation, released on completion. */
    readonly pendingBytes: number;
    readonly requestId: number;
    readonly gesture: "edit" | "paste";
    readonly direction: PretableHistoryDirection;
  };
  readonly lastRefusal?: PretableHistoryRefusal;
}

/** One forward gesture. Capture each source before awaiting validation. @public */
export interface PretableHistoryLease<
  Row extends object,
  Id extends PretableRowId,
> {
  readonly remainingBytes: number;
  /** Call once before mapping a clipped paste rectangle. False terminates the request. */
  preflight(rows: number, columns: number): boolean;
  /** Reserve additional candidate, outcome or diagnostic storage plus scalar payloads. */
  reserve(bytes: number, ...values: unknown[]): boolean;
  /** Cancel only this lease. Safe after unmount or supersession. */
  cancel(reason?: PretableHistoryRefusal): void;
  capture(rowId: Id, row?: Row): boolean;
  submit(
    cells: readonly {
      readonly rowId: Id;
      readonly columnId: string;
      readonly changes: Partial<Row>;
    }[],
    counts?: { readonly rejected: number; readonly clipped: number },
  ): Promise<PretableHistoryResult>;
}

/** A single dataset's history. Methods are safe to pass to external-store hooks. @public */
export interface PretableHistoryController<
  Row extends object,
  Id extends PretableRowId,
  Kind extends "rows" | "model" = "rows" | "model",
> {
  readonly kind: Kind;
  readonly hasPolicy: boolean;
  subscribe(listener: () => void): () => void;
  cancelPending(): boolean;
  clear(): void;
  /** Invalidate the entire identity lifetime before removal, reuse or replacement. */
  barrier(): void;
  /** Report committed same-owner updates. Use barrier when the keys are unknown. */
  externalChange(
    changes: Iterable<{ readonly rowId: Id; readonly key: string }>,
  ): void;
  dispose(): void;
  getSnapshot(): PretableHistorySnapshot;
  begin(gesture: "edit" | "paste"): PretableHistoryLease<Row, Id> | undefined;
  undo(): Promise<PretableHistoryResult>;
  redo(): Promise<PretableHistoryResult>;
}
