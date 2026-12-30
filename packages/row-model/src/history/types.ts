import type { PretableRowId } from "../column-types";

/** The original gesture or the requested replay direction. @public */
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
  /** Number of reviewed cells in a batch edit, including on replay. */
  readonly batchCount?: number;
  readonly accepted: number;
  readonly rejected: number;
  readonly clipped: number;
}

/** Values are always in write order, including on undo. @public */
export interface PretableHistoryProposal<
  Id extends PretableRowId,
> extends PretableHistoryLabel {
  readonly owner: string | number;
  /** Stable across the original gesture and its replays. */
  readonly commandId: number;
  /** Unique per submission within this controller. */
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
    /** The captured token for the authoritative compare-and-swap. */
    readonly version: unknown;
    readonly previousRow: Row;
    readonly row: Row;
  }[];
}

/** One direct field in one displayed column, captured in review order. @public */
export interface PretableHistoryRangeEdit<Id extends PretableRowId> {
  /** Fill Down guards the first captured row and copies its exact value to every following row. */
  readonly mode?: "fillDown";
  readonly columnId: string;
  readonly key: string;
  /** Pure, synchronous check of the originating surface, selection and report. */
  readonly isCurrent: () => boolean;
  /** Approve the complete normalized proposal, including unchanged targets. */
  readonly validate: (
    proposal: PretableHistoryProposal<Id>,
  ) => boolean | Promise<boolean>;
}

/** Changed replacements and the complete range to verify atomically. @public */
export interface PretableHistoryRangeBatch<
  Row extends object,
  Id extends PretableRowId,
> extends PretableHistoryBatch<Row, Id> {
  /** Includes the Fill Down source and unchanged destinations in capture order. */
  readonly targets: readonly {
    readonly rowId: Id;
    readonly version: unknown;
  }[];
  /** Call exactly once before the final callback-free version checks and swap. Return false without writing if this fails. */
  readonly isCurrent: () => boolean;
}

/** Authoritative local store callbacks for one dataset generation. @public */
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
  /** Return the same stable ID before and after applying any supported patch. */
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
  /**
   * Opt in to range and batch edits. In one synchronous operation check batch.isCurrent(),
   * verify all target versions and swap all changed rows or none. Invoke no
   * callbacks between the guard, final version checks and the swap.
   * Batch Undo and Redo also use this callback. Other replays use
   * compareAndSwap. Notify subscribers only after confirmation.
   */
  readonly compareAndSwapRange?: (
    batch: PretableHistoryRangeBatch<Row, Id>,
  ) => boolean;
}

/** Reason a request completed without applying its proposed write. @public */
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

/** Outcome of a single request, with cell counts when available. @public */
export type PretableHistoryResult =
  | (PretableHistoryLabel & {
      readonly status: "committed" | "noop";
      /** Supplied on commit. Stable across the original gesture and its replays. */
      readonly commandId?: number;
      readonly direction: PretableHistoryDirection;
      readonly changedFields: number;
    })
  | (Partial<PretableHistoryLabel> & {
      readonly status: "refused";
      readonly reason: PretableHistoryRefusal;
    });

/** Stable, value-free external store snapshot. @public */
export interface PretableHistorySnapshot {
  /** Changes when a barrier, clear or disposal invalidates existing drafts. */
  readonly identityGeneration: number;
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
  /** Fill Down only. Recheck policy, origin and captured values and versions, ending a stale request. */
  isCurrent?(): boolean;
  /** Call once before mapping a clipped paste or capturing a Fill Down selection (2–16 rows including source, one column). False terminates the request. */
  preflight(rows: number, columns: number): boolean;
  /**
   * Optionally record final cell counts once validation completes, before
   * staging and vetoes. Refusals retain these counts. Submission must agree
   * with the recorded accepted count and may omit the other counts.
   */
  setPasteCounts(accepted: number, rejected: number, clipped: number): boolean;
  /** Reserve additional candidate, outcome or diagnostic storage plus scalar payloads. */
  reserve(bytes: number, ...values: unknown[]): boolean;
  /** Cancel only this lease. Safe after unmount or supersession. */
  cancel(reason?: PretableHistoryRefusal): void;
  /** Capture the authoritative row. An optional expected row must be the same record. */
  capture(rowId: Id, row?: Row): boolean;
  /** Submit all accepted cells once, in target order. Include skipped counts separately. */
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
  /** True when the owner supplies an authorization callback. */
  readonly hasPolicy: boolean;
  /** True only for an owner capable of guarded atomic range edits. */
  readonly supportsRangeEdit?: boolean;
  /** True only for an owner capable of guarded atomic batch edits. */
  readonly supportsBatchEdit?: boolean;
  /** True when the range writer also guards a read-only Fill Down source. */
  readonly supportsFillDown?: boolean;
  subscribe(listener: () => void): () => void;
  /** Return true if a pending request was cancelled before the synchronous write. */
  cancelPending(): boolean;
  /** Cancel pending work and release both stacks without changing the dataset. */
  clear(): void;
  /** Invalidate the entire identity lifetime before removal, reuse or replacement. */
  barrier(): void;
  /** Report committed same-owner updates. Use barrier when the keys are unknown. */
  externalChange(
    changes: Iterable<{ readonly rowId: Id; readonly key: string }>,
  ): void;
  /** Permanently revoke requests, detach subscriptions and release both stacks. */
  dispose(): void;
  /** Read the current immutable status without any stored row or field values. */
  getSnapshot(): PretableHistorySnapshot;
  /**
   * Claim a forward gesture. Returns undefined when busy, disposed or
   * unsupported. For an edit with range checks, capture every target in order
   * before validation and submit one cell per destination in the same order.
   * Fill Down captures the source first and omits it from submission.
   */
  begin(
    gesture: "edit" | "paste",
    range?: PretableHistoryRangeEdit<Id>,
  ): PretableHistoryLease<Row, Id> | undefined;
  /** Apply the inverse of the latest command if all expected fields still match. */
  undo(): Promise<PretableHistoryResult>;
  /** Reapply the latest undone command without repeating normalization. */
  redo(): Promise<PretableHistoryResult>;
}
