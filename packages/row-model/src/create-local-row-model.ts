import {
  runPreparation,
  type PretablePreparationOptions,
  type PretablePreparationPhase,
} from "./local-preparation";
import {
  awaitingBinding,
  captureGrant,
  createBinding,
  type QuickFilterBinding,
  type PretableQuickFilter,
} from "./quick-filter";
import { isDirectAccessor, sameAccessor } from "./direct-accessor";
import type { PretableHistoryBatch } from "./history/types";
import {
  bindModelHistory,
  type ModelHistoryBinding,
  type PretableModelHistoryOptions,
} from "./history/model";
import { createSummaryBuild, retainSummaryScopes } from "./summary-index";
import type { PretableSummaryScope } from "./summary-types";
import {
  compileQuery,
  hasLocalAuthority,
  fillSortKeysFromPrevious,
  isFilterOnlyChange,
  isSortOnlyChange,
  type CompiledFilterAuthority,
  type CompiledQuery,
  type CompiledSortAuthority,
} from "./compiled-query";
import { rebuildRootForFilterOnlyChange } from "./filter-rebuild";
import { rebuildRootForSortOnlyChange } from "./sort-rebuild";
import {
  createCooperativeTransitionCandidate,
  createCooperativeTransitionRuntime,
  runCooperativeTransitionSlice,
  type CooperativeTransitionCandidate,
  type CooperativeTransitionScheduler,
} from "./cooperative-transition";
import { createPivotSession, pivotAccessorsChanged } from "./pivot";
import type { PretablePivotScope } from "./pivot-types";
import { createDistinctValueManager } from "./distinct-values";
import type { LocalRowModelInstrumentation } from "./diagnostics";
import {
  createChangeJournal,
  getChangeJournalDiagnosticsForTesting,
  type ChangeJournal,
  type ChangeJournalDiagnostics,
} from "./change-journal";
import type {
  ColumnDescriptorOf,
  ColumnIdOf,
  PretableDerivationsFor,
  PretableQueryFor,
  PretableRowId,
} from "./column-types";
import {
  PretableDisposedModelError,
  findPretableReentrantMutationError,
  PretableReentrantMutationError,
  PretableRowModelError,
  PretableTransitionCancelledError,
  type PretableTransitionCancellationReason,
  type PretableRowModelOperation,
} from "./errors";
import type {
  ExpansionRoot,
  PretableRevisionCause,
  RevisionRoot,
  RowRecord,
} from "./internal-types";
import {
  attachGroupIndex,
  getGroupIndex,
  setGroupOverride,
} from "./group-index";
import { createPersistentMap } from "./persistent/persistent-map";
import {
  buildInitialRowStoreCooperatively,
  buildRowStore,
  captureRowId,
} from "./row-store";
import { createSlotAllocator, type SlotAllocator } from "./slot-allocator";
import type {
  PretableRowIntegrityDiagnostic,
  PretableRowIntegrityDiagnosticSink,
} from "./row-integrity";
import type {
  PretableDerivationTransition,
  PretableChangeOperation,
  PretableDistinctValueQuery,
  PretableExpansionDefault,
  PretableGroupId,
  PretableMutationResult,
  PretableMutationIssue,
  PretableQueryTransition,
  PretableRowModel,
  PretableRowModelState,
  PretableTransaction,
  PretableVisibleRow,
  PretableVisibleRowRef,
} from "./types";
import { EMPTY_MEMBERSHIP } from "./membership-bitset";
import {
  buildInitialVisibleIndexCooperatively,
  createFlatSnapshot,
  createVisibleIndex,
  membershipFromFlatTree,
} from "./visible-index";
import {
  applyFlatTransactionDraft,
  replaceFlatRowsDraft,
} from "./transaction-draft";

function createSnapshot<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  root: RevisionRoot<TRow, TRowId, TColumns>,
  instrumentation: LocalRowModelInstrumentation | undefined,
  modelIdentity: object,
  savedRevision: number,
): PretableRowModelState<TRow, TRowId, TColumns>["snapshot"] {
  const snapshot = createFlatSnapshot(root, modelIdentity, savedRevision);
  if (instrumentation === undefined) return snapshot;
  const count = <T>(value: T | undefined): T | undefined => {
    if (value !== undefined) instrumentation.work.snapshotOutputRowsRead += 1;
    return value;
  };
  const instrumentedSnapshot = Object.freeze({
    ...snapshot,
    rowAt: (index: number) => count(snapshot.rowAt(index)),
    range: (start: number, end: number) => {
      const rows = snapshot.range(start, end);
      instrumentation.work.snapshotOutputRowsRead += rows.length;
      return rows;
    },
    // The dense range read is a visible-row output walk like `range`; the
    // k-sized reads (`ɵslotOfRowId`, `ɵslotCapacity`) pass through the
    // spread above uncounted.
    ɵvisibleSlotRange: (start: number, end: number) => {
      const slots = snapshot.ɵvisibleSlotRange?.(start, end);
      if (slots !== undefined) {
        instrumentation.work.snapshotOutputRowsRead += slots.length;
      }
      return slots;
    },
    dataRowAt: (index: number) => count(snapshot.dataRowAt(index)),
    firstDataRow: () => count(snapshot.firstDataRow()),
    lastDataRow: () => count(snapshot.lastDataRow()),
    nextDataRow: (ref: PretableVisibleRowRef<TRowId>) =>
      count(snapshot.nextDataRow(ref)),
    previousDataRow: (ref: PretableVisibleRowRef<TRowId>) =>
      count(snapshot.previousDataRow(ref)),
  });
  instrumentation.snapshotRoots.set(instrumentedSnapshot, root);
  instrumentation.currentRevisionRoot = root;
  return instrumentedSnapshot;
}

/**
 * Default resident-row ceiling for the synchronous sort-only fast path.
 * Measured, not guessed: the 2026-08-27 browser sweep
 * (`docs/superpowers/specs/2026-08-27-size-gate-sync-paths-results.md`) put
 * the sort path's crossover of the dense-handle arc's 50ms single-block bar
 * near 10k rows (64ms observed at 15k); the default halves the crossover for
 * 2x headroom on machines slower than the sweep's.
 */
export const SORT_FAST_PATH_ROW_LIMIT_DEFAULT = 5_000;

/**
 * Default resident-row ceiling for the synchronous filter-only fast path.
 * From the same sweep: the filter path's 50ms-bar crossover sits near 30k
 * rows (50ms first observed there; 87-93ms at 50k), halved for the same 2x
 * slower-machine headroom.
 */
export const FILTER_FAST_PATH_ROW_LIMIT_DEFAULT = 15_000;

interface CreateLocalRowModelBaseOptions<
  TColumns,
  TRowId extends PretableRowId,
> {
  readonly rows: readonly RowForColumns<TColumns>[];
  readonly columns: TColumns;
  readonly derivations?: PretableDerivationsFor<TColumns>;
  readonly query?: PretableQueryFor<TColumns>;
  /** Rows-mode presentation that may replace its own initial grant. @internal */
  readonly ɵquickFilterOwner?: object;
  /** Internal immutable rows owner. Use transient builders at ingest. @internal */
  readonly ɵimmutableBatchRows?: boolean;
  readonly quickFilter?: PretableQuickFilter<
    RowForColumns<TColumns>,
    TRowId,
    ColumnIdOf<TColumns>
  >;
  readonly initialExpansion?: PretableExpansionDefault;
  /**
   * Selects whether published group aggregate outputs use the all-row or
   * post-filter population. Only the selected population is indexed (#500
   * cycle 2); this choice is fixed for the lifetime of the model and
   * defaults to `false`.
   */
  readonly aggregateFilteredRows?: boolean;
  /**
   * Declares who selected the records handed to `rows`. `"external"` keeps
   * `query.filters` published in every reported query and stops the engine
   * re-applying them, so a window that answers a previous query survives on
   * screen while the next one loads. Defaults to `"engine"`.
   *
   * Reached from React through `processing.filter` in rows mode, and mutable
   * afterwards through {@link ɵsetLocalRowModelFilterAuthority} because
   * `processing` is a render-time prop rather than a construction argument.
   *
   * @internal
   */
  readonly ɵfilterAuthority?: CompiledFilterAuthority;
  /**
   * Who ordered the rows handed in. `"external"` keeps `query.sort` reported
   * while the engine stops re-applying it. Set at construction for the same
   * reason as {@link ɵfilterAuthority} — the initial store is built inside
   * `createLocalRowModel`, so a model created under engine authority would
   * paint one locally-sorted frame before any effect could correct it — and
   * flipped afterwards through {@link ɵsetLocalRowModelSortAuthority}.
   *
   * @internal
   */
  readonly ɵsortAuthority?: CompiledSortAuthority;
  /** Overrides the bounded consumer journal size for diagnostics and tests. */
  readonly changeJournalCapacity?: number;
  /** Internal deterministic scheduler injection for cooperative rebuilds. */
  readonly transitionScheduler?: CooperativeTransitionScheduler;
  /** Internal deterministic monotonic clock injection for cooperative rebuilds. */
  readonly transitionClock?: () => number;
  /** Maximum cooperative work-slice duration; checked after every unit. */
  readonly transitionBudgetMs?: number;
  /**
   * Resident-row ceiling for the synchronous sort-only fast path; above it a
   * sort-only change takes the cooperative transition instead. Defaults to
   * `SORT_FAST_PATH_ROW_LIMIT_DEFAULT`, measured against the arc's 50ms
   * single-block bar. Injected by tests so both sides of the dispatch are
   * pinnable with small fixtures.
   *
   * @internal
   */
  readonly ɵsortFastPathRowLimit?: number;
  /**
   * The filter-only twin of `ɵsortFastPathRowLimit`; the limits differ
   * because the paths' cost curves do (a filter change runs one bulk verdict
   * pass and sorts only flipped-in rows, a sort change re-sorts the whole
   * visible set). Defaults to `FILTER_FAST_PATH_ROW_LIMIT_DEFAULT`.
   *
   * @internal
   */
  readonly ɵfilterFastPathRowLimit?: number;
  /** Internal deterministic hard cap for work units when clocks stall. */
  readonly transitionMaxUnitsPerSlice?: number;
  /** Internal cache bound override for distinct-value tests and diagnostics. */
  readonly distinctValueCacheCapacity?: number;
  readonly onDiagnostic?: (
    diagnostic: PretableRowIntegrityDiagnostic<TRowId>,
  ) => void;
}

const modelChangeJournals = new WeakMap<object, ChangeJournal<PretableRowId>>();
const optionInstrumentation = new WeakMap<
  object,
  LocalRowModelInstrumentation
>();
const modelRevisionCauses = new WeakMap<object, () => PretableRevisionCause>();
const modelActiveTransitionCandidates = new WeakMap<
  object,
  () => object | undefined
>();
const modelGrantSetters = new WeakMap<
  object,
  (owner: object, grant: unknown, schema?: readonly unknown[]) => void
>();

/** Replace a rows-mode grant. Constructor grants belong to the explicit model. @internal */
export function ɵsetLocalRowModelQuickFilter<
  Row extends object,
  RowId extends PretableRowId,
  Id extends string,
>(
  model: object,
  owner: object,
  grant: PretableQuickFilter<Row, RowId, Id> | undefined,
  schema?: readonly { readonly id: string }[],
): void {
  const set = modelGrantSetters.get(model);
  if (!set) throw new TypeError("Quick Filter requires a built-in rows model.");
  set(owner, grant, schema);
}

const modelFilterAuthoritySetters = new WeakMap<
  object,
  (authority: CompiledFilterAuthority) => void
>();
const modelSortAuthoritySetters = new WeakMap<
  object,
  (authority: CompiledSortAuthority) => void
>();
const modelSlotInternals = new WeakMap<
  object,
  () => {
    readonly root: RevisionRoot<object, PretableRowId, unknown>;
    readonly slots: SlotAllocator;
  }
>();

/**
 * Re-declares who selected the loaded records, recompiling the plan when the
 * answer changes. Deliberately a registry lookup rather than a method on
 * `PretableRowModel`: only the rows-mode React surface needs it — a consumer
 * who builds their own model already decides what goes into the query — and
 * the public model interface should not grow a knob that boundary excludes.
 *
 * Silently ignores any model this module did not create. Callers must still
 * withhold it from models they do not own — a consumer-supplied model built by
 * `createLocalRowModel` is registered here too, and moving its authority would
 * be exactly the explicit-model change this design excludes.
 *
 * @internal
 */
export function ɵsetLocalRowModelFilterAuthority(
  model: object,
  // Spelled out rather than named as `CompiledFilterAuthority`: this is the one
  // declaration that crosses into `@pretable/core`'s entry point, and naming an
  // unexported alias there is a forgotten export the public-API guard rejects.
  authority: "engine" | "external",
): void {
  modelFilterAuthoritySetters.get(model)?.(authority);
}

/**
 * Re-declares who ordered the loaded records. The sort twin of
 * `ɵsetLocalRowModelFilterAuthority`, with the same registry design and
 * the same ownership rule: withhold it from models the surface does not own.
 *
 * @internal
 */
export function ɵsetLocalRowModelSortAuthority(
  model: object,
  authority: "engine" | "external",
): void {
  modelSortAuthoritySetters.get(model)?.(authority);
}

/** Direct diagnostics seam; intentionally absent from the package barrel. */
export function registerLocalRowModelInstrumentationForTesting(
  options: object,
  instrumentation: LocalRowModelInstrumentation,
): void {
  optionInstrumentation.set(options, instrumentation);
}

export function getLocalRowModelRevisionCauseForTesting(
  model: object,
): PretableRevisionCause {
  const read = modelRevisionCauses.get(model);
  if (read === undefined) {
    throw new TypeError("Diagnostics require a local pretable row model.");
  }
  return read();
}

export function getLocalRowModelActiveTransitionCandidateForTesting(
  model: object,
): object | undefined {
  const read = modelActiveTransitionCandidates.get(model);
  if (read === undefined) {
    throw new TypeError("Diagnostics require a local pretable row model.");
  }
  return read();
}

/**
 * Committed-root and slot-allocator seam for the slot-lifecycle tests;
 * intentionally absent from the package barrel.
 *
 * @internal test-only
 */
export function getLocalRowModelSlotInternalsForTesting(model: object): {
  readonly root: RevisionRoot<object, PretableRowId, unknown>;
  readonly slots: SlotAllocator;
} {
  const read = modelSlotInternals.get(model);
  if (read === undefined) {
    throw new TypeError("Diagnostics require a local pretable row model.");
  }
  return read();
}

export function getLocalRowModelChangeJournalDiagnosticsForTesting(
  model: object,
): ChangeJournalDiagnostics {
  const journal = modelChangeJournals.get(model);
  if (journal === undefined) {
    throw new TypeError("Diagnostics require a local pretable row model.");
  }
  return getChangeJournalDiagnosticsForTesting(journal);
}

/** @public */
export type CreateLocalRowModelOptions<
  TColumns,
  TRowId extends PretableRowId,
> = CreateLocalRowModelBaseOptions<TColumns, TRowId> & {
  readonly getRowId: (row: RowForColumns<TColumns>) => TRowId;
};

type RowForColumns<TColumns> =
  ColumnDescriptorOf<TColumns> extends {
    readonly row: infer TRow extends object;
  }
    ? TRow
    : never;

type DefaultRowId<TColumns> =
  RowForColumns<TColumns> extends {
    readonly id: infer TRowId extends PretableRowId;
  }
    ? TRowId
    : never;

/** @public */
export type CreateLocalRowModelWithDefaultIdOptions<TColumns> =
  RowForColumns<TColumns> extends { readonly id: PretableRowId }
    ? CreateLocalRowModelBaseOptions<TColumns, DefaultRowId<TColumns>> & {
        readonly getRowId?: undefined;
      }
    : never;

type RuntimeCreateLocalRowModelOptions<
  TColumns,
  TRowId extends PretableRowId,
> = CreateLocalRowModelBaseOptions<TColumns, TRowId> & {
  readonly getRowId?: (row: RowForColumns<TColumns>) => TRowId;
};

interface ActiveTransition<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
> {
  readonly id: number;
  readonly operation: "set-query" | "set-derivations";
  readonly candidate: CooperativeTransitionCandidate<TRow, TRowId, TColumns>;
  readonly summaryPlan: CompiledQuery<TColumns>;
  summaryScopesKey: string;
  summaryBuild:
    ReturnType<typeof createSummaryBuild<TRow, TRowId, TColumns>> | undefined;
  readonly finished: Promise<number>;
  readonly resolve: (revision: number) => void;
  readonly reject: (error: unknown) => void;
  cancelScheduled: (() => void) | undefined;
}

class PretableSetRowsExecutionError extends PretableRowModelError {
  readonly name = "PretableSetRowsExecutionError";
  readonly rowIds: readonly PretableRowId[] | undefined;
  readonly groupValues: readonly unknown[] | undefined;
  readonly groupId: PretableGroupId | undefined;
  readonly value: unknown;

  constructor(error: PretableRowModelError) {
    super(error.code, error.message, {
      operation: "set-rows",
      rowId: error.rowId,
      columnId: error.columnId,
      cause: error.cause,
    });
    const detailed = error as PretableRowModelError & {
      readonly rowIds?: readonly PretableRowId[];
      readonly groupValues?: readonly unknown[];
      readonly groupId?: PretableGroupId;
      readonly value?: unknown;
    };
    this.rowIds = detailed.rowIds && Object.freeze([...detailed.rowIds]);
    this.groupValues =
      detailed.groupValues && Object.freeze([...detailed.groupValues]);
    this.groupId = detailed.groupId;
    this.value = detailed.value;
  }
}

class PretableOperationExecutionError extends PretableRowModelError {
  readonly name = "PretableOperationExecutionError";
  readonly rowIds: readonly PretableRowId[] | undefined;
  readonly groupValues: readonly unknown[] | undefined;
  readonly groupId: PretableGroupId | undefined;
  readonly value: unknown;

  constructor(
    error: PretableRowModelError,
    operation: PretableRowModelOperation,
  ) {
    super(error.code, error.message, {
      operation,
      rowId: error.rowId,
      columnId: error.columnId,
      cause: error.cause,
    });
    const detailed = error as PretableRowModelError & {
      readonly rowIds?: readonly PretableRowId[];
      readonly groupValues?: readonly unknown[];
      readonly groupId?: PretableGroupId;
      readonly value?: unknown;
    };
    this.rowIds = detailed.rowIds && Object.freeze([...detailed.rowIds]);
    this.groupValues =
      detailed.groupValues && Object.freeze([...detailed.groupValues]);
    this.groupId = detailed.groupId;
    this.value = detailed.value;
  }
}

function remapOperationError(
  error: unknown,
  operation: PretableRowModelOperation,
): unknown {
  if (
    error instanceof PretableRowModelError &&
    error.code !== "reentrant-mutation" &&
    error.operation !== operation
  ) {
    return new PretableOperationExecutionError(error, operation);
  }
  return error;
}

function remapSetRowsError(error: unknown): unknown {
  if (
    error instanceof PretableRowModelError &&
    error.code !== "reentrant-mutation" &&
    error.operation !== "set-rows"
  ) {
    return new PretableSetRowsExecutionError(error);
  }
  return error;
}

// A rows owner may publish a new immutable array for just a handful of
// replacements. Never keep a discarded application array alive for this hint.
function rememberRows<Row extends object>(rows: readonly Row[]) {
  return typeof WeakRef === "function" &&
    typeof rows === "object" &&
    rows !== null
    ? new WeakRef(rows)
    : undefined;
}

// Keep the hot reference scan independent of validation and draft creation.
// SameValue accepts identical references without inspecting the row objects
// for NaN on V8. Check four positions per loop, stopping at the first change.
function nextRowDifference<Row extends object>(
  previous: readonly Row[],
  next: readonly Row[],
  index: number,
) {
  const length = next.length;
  for (; index <= length - 4; index += 4) {
    if (!Object.is(previous[index], next[index])) return index;
    if (!Object.is(previous[index + 1], next[index + 1])) return index + 1;
    if (!Object.is(previous[index + 2], next[index + 2])) return index + 2;
    if (!Object.is(previous[index + 3], next[index + 3])) return index + 3;
  }
  for (; index < length; index++) {
    if (!Object.is(previous[index], next[index])) return index;
  }
  return length;
}

function batchReplacements<
  Row extends object,
  Id extends PretableRowId,
  Columns,
>(
  previous: readonly Row[],
  next: readonly Row[],
  root: RevisionRoot<Row, Id, Columns>,
  getRowId: (row: Row) => Id,
): PretableHistoryBatch<Row, Id>["rows"] | Map<Row, Id> | undefined {
  const changed: { index: number; previousRow: Row; row: Row }[] = [];
  try {
    // Ordinary arrays have the same iteration order as indexed reads. Other
    // inputs need setRows' Array.from capture and complete ID validation.
    if (
      previous === next ||
      !Array.isArray(previous) ||
      !Array.isArray(next) ||
      previous.length !== next.length ||
      next.length !== root.rows.size ||
      Object.getPrototypeOf(previous) !== Array.prototype ||
      Object.getPrototypeOf(next) !== Array.prototype ||
      previous[Symbol.iterator] !== Array.prototype.values ||
      next[Symbol.iterator] !== Array.prototype.values
    )
      return;
    for (
      let index = nextRowDifference(previous, next, 0);
      index < next.length;
      index = nextRowDifference(previous, next, index + 1)
    ) {
      const row = next[index]!;
      if (changed.length === 16 || !row || typeof row !== "object") return;
      changed.push({ index, previousRow: previous[index]!, row });
    }
  } catch (error) {
    // The ordinary replacement path owns input error reporting.
    if (findPretableReentrantMutationError(error)) throw error;
    return;
  }
  // Use the incoming ID to look up the committed row. Both its reference and
  // source position must match, even after a reorder has reassigned slots.
  const replacements: PretableHistoryBatch<Row, Id>["rows"][number][] = [];
  for (const { index, previousRow, row } of changed) {
    const rowId = captureRowId(row, getRowId);
    const record = root.rows.get(rowId);
    if (
      !record ||
      record.row !== previousRow ||
      record.sourceOrder !== index ||
      record.integrity.kind === "fingerprinted"
    ) {
      // Structural changes need a full replacement. Carry the checked IDs
      // over so the fallback still calls the accessor once per input row.
      const checked = new Map<Row, Id>([[row, rowId]]);
      for (const item of replacements) checked.set(item.row, item.rowId);
      return checked;
    }
    replacements.push({ rowId, previousRow, version: previousRow, row });
  }
  return replacements;
}

function emitDiagnostics<TRowId extends PretableRowId>(
  diagnostics: readonly PretableRowIntegrityDiagnostic<TRowId>[],
  sink: PretableRowIntegrityDiagnosticSink<TRowId> | undefined,
): void {
  if (sink === undefined) return;
  for (const diagnostic of diagnostics) {
    try {
      sink(diagnostic);
    } catch {
      // Diagnostics run after publication and never change command success.
    }
  }
}

const READY = Object.freeze({ kind: "ready" as const });
const DISPOSED = Object.freeze({ kind: "disposed" as const });

function emptyQuery<TColumns>(): PretableQueryFor<TColumns> {
  return Object.freeze({
    filters: Object.freeze([]),
    sort: Object.freeze([]),
    rowGroups: Object.freeze([]),
  }) as PretableQueryFor<TColumns>;
}

function createExpansionRoot(
  policy: PretableExpansionDefault | undefined,
): ExpansionRoot {
  // Expanded, not collapsed. Grouping here is an interactive act as much as a
  // configuration one — the user drags a column into the group panel while
  // reading their rows — and collapsing on drop makes the data they were just
  // looking at disappear. AG Grid (`groupDefaultExpanded: 0`) and TanStack
  // (empty expanded map) both default collapsed, where grouping is set up by a
  // developer before the user arrives; `{ kind: "through-depth" }` is the
  // escape hatch for datasets too large to open at once.
  const defaultPolicy = Object.freeze(
    policy === undefined ? { kind: "expanded" as const } : { ...policy },
  );
  return Object.freeze({
    default: defaultPolicy,
    overrides: createPersistentMap<PretableGroupId, boolean>(),
    state: Object.freeze({ default: defaultPolicy, overrideCount: 0 }),
  });
}

function mutationResult<TRowId extends PretableRowId>(
  previousRevision: number,
  revision: number,
  counts: Partial<
    Pick<
      PretableMutationResult<TRowId>,
      "added" | "updated" | "removed" | "unchanged" | "ignored"
    >
  > = {},
  issues: readonly PretableMutationIssue<TRowId>[] = [],
): PretableMutationResult<TRowId> {
  return Object.freeze({
    previousRevision,
    revision,
    added: counts.added ?? 0,
    updated: counts.updated ?? 0,
    removed: counts.removed ?? 0,
    unchanged: counts.unchanged ?? 0,
    ignored: counts.ignored ?? 0,
    issues: Object.freeze(Array.from(issues)),
  });
}

function visibleRef<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  row: PretableVisibleRow<TRow, TRowId, TColumns>,
): PretableVisibleRowRef<TRowId> {
  return row.kind === "data"
    ? Object.freeze({ kind: "data" as const, rowId: row.rowId })
    : Object.freeze({ kind: "group" as const, groupId: row.groupId });
}

function expansionChangeOperations<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  previous: PretableRowModelState<TRow, TRowId, TColumns>["snapshot"],
  next: PretableRowModelState<TRow, TRowId, TColumns>["snapshot"],
  groupId: PretableGroupId,
): readonly PretableChangeOperation<TRowId>[] {
  const ref = Object.freeze({ kind: "group" as const, groupId });
  const previousIndex = previous.indexOf(ref);
  const index = next.indexOf(ref);
  if (previousIndex < 0 || index < 0) return Object.freeze([]);
  const previousGroup = previous.rowAt(previousIndex);
  const nextGroup = next.rowAt(index);
  if (previousGroup?.kind !== "group" || nextGroup?.kind !== "group") {
    return Object.freeze([]);
  }
  const operations: PretableChangeOperation<TRowId>[] = [];
  if (previousGroup.expanded !== nextGroup.expanded) {
    operations.push(
      Object.freeze({
        kind: "update" as const,
        ref,
        index,
        fields: Object.freeze(["expanded" as const]),
      }),
    );
  }
  if (previousGroup.expanded && !nextGroup.expanded) {
    const descendants: {
      readonly ref: PretableVisibleRowRef<TRowId>;
      readonly previousIndex: number;
    }[] = [];
    for (
      let descendantIndex = previousIndex + 1;
      descendantIndex < previous.visibleRowCount;
      descendantIndex += 1
    ) {
      const row = previous.rowAt(descendantIndex);
      if (row === undefined || row.depth <= previousGroup.depth) break;
      descendants.push({
        ref: visibleRef(row),
        previousIndex: descendantIndex,
      });
    }
    for (const descendant of descendants.reverse()) {
      operations.push(
        Object.freeze({ kind: "remove" as const, ...descendant }),
      );
    }
  } else if (!previousGroup.expanded && nextGroup.expanded) {
    for (
      let descendantIndex = index + 1;
      descendantIndex < next.visibleRowCount;
      descendantIndex += 1
    ) {
      const row = next.rowAt(descendantIndex);
      if (row === undefined || row.depth <= nextGroup.depth) break;
      operations.push(
        Object.freeze({
          kind: "insert" as const,
          ref: visibleRef(row),
          index: descendantIndex,
        }),
      );
    }
  }
  return Object.freeze(operations);
}

/**
 * Creates the persistent, framework-independent local row model.
 * @public
 */
export function createLocalRowModel<const TColumns extends readonly unknown[]>(
  options: CreateLocalRowModelWithDefaultIdOptions<TColumns>,
): PretableRowModel<RowForColumns<TColumns>, DefaultRowId<TColumns>, TColumns>;
/** @public */
export function createLocalRowModel<
  const TColumns extends readonly unknown[],
  const TRowId extends PretableRowId,
>(
  options: CreateLocalRowModelOptions<TColumns, TRowId>,
): PretableRowModel<RowForColumns<TColumns>, TRowId, TColumns>;
/** @public */
export function createLocalRowModel<
  const TColumns extends readonly unknown[],
  const TRowId extends PretableRowId,
>(
  options: RuntimeCreateLocalRowModelOptions<TColumns, TRowId>,
): PretableRowModel<RowForColumns<TColumns>, TRowId, TColumns> {
  const result = initializeLocalRowModel(options, false).next();
  if (!result.done) throw new Error("Synchronous initialization yielded.");
  return result.value;
}

/** @public */
export function prepareLocalRowModel<const TColumns extends readonly unknown[]>(
  options: CreateLocalRowModelWithDefaultIdOptions<TColumns>,
  preparation?: PretablePreparationOptions,
): Promise<
  PretableRowModel<RowForColumns<TColumns>, DefaultRowId<TColumns>, TColumns>
>;
/** @public */
export function prepareLocalRowModel<
  const TColumns extends readonly unknown[],
  const TRowId extends PretableRowId,
>(
  options: CreateLocalRowModelOptions<TColumns, TRowId>,
  preparation?: PretablePreparationOptions,
): Promise<PretableRowModel<RowForColumns<TColumns>, TRowId, TColumns>>;
export async function prepareLocalRowModel<
  const TColumns extends readonly unknown[],
  const TRowId extends PretableRowId,
>(
  options: RuntimeCreateLocalRowModelOptions<TColumns, TRowId>,
  preparation?: PretablePreparationOptions,
) {
  const runtime = createCooperativeTransitionRuntime({
    scheduler: options.transitionScheduler,
    now: options.transitionClock,
    budgetMs: options.transitionBudgetMs,
    maxUnitsPerSlice: options.transitionMaxUnitsPerSlice,
  });
  return runPreparation(
    initializeLocalRowModel(options, true),
    runtime,
    preparation,
  );
}

// Both entry points construct the same model around one revision-zero root.
// Only the cooperative path suspends, always before the model becomes visible.
function* initializeLocalRowModel<
  const TColumns extends readonly unknown[],
  const TRowId extends PretableRowId,
>(
  options: RuntimeCreateLocalRowModelOptions<TColumns, TRowId>,
  cooperative: boolean,
): Generator<
  PretablePreparationPhase,
  PretableRowModel<RowForColumns<TColumns>, TRowId, TColumns>
> {
  if (cooperative) yield "validating";
  type TRow = RowForColumns<TColumns>;
  const instrumentation = optionInstrumentation.get(options);
  optionInstrumentation.delete(options);
  const columns = Object.freeze(
    Array.from(options.columns),
  ) as unknown as TColumns;
  const getRowId =
    options.getRowId ??
    ((row: TRow): TRowId =>
      (row as TRow & { readonly id: unknown }).id as TRowId);
  const requestedDerivations = (options.derivations ??
    columns) as PretableDerivationsFor<TColumns>;
  const requestedQuery = options.query ?? emptyQuery<TColumns>();
  let filterAuthority: CompiledFilterAuthority =
    options.ɵfilterAuthority ?? "engine";
  let sortAuthority: CompiledSortAuthority = options.ɵsortAuthority ?? "engine";
  type Grant = PretableQuickFilter<TRow, TRowId, ColumnIdOf<TColumns>>;
  type Capability = NonNullable<
    PretableRowModel<TRow, TRowId, TColumns>["ɵquickFilter"]
  >;
  let grant = options.quickFilter && captureGrant(options.quickFilter, columns);
  let binding: QuickFilterBinding | undefined;
  const rowsOwner = options.ɵquickFilterOwner;
  const immutableBatchRows = options.ɵimmutableBatchRows === true;
  let owner: object | undefined = rowsOwner;
  let requested: PretableQueryFor<TColumns> | undefined;
  let queryPlan = compileQuery({
    cooperativeInitialization: cooperative,
    quickFilterBinding: grant ? awaitingBinding : undefined,
    derivations: requestedDerivations,
    query: requestedQuery,
    filterAuthority,
    sortAuthority,
  });
  let derivations = queryPlan.derivations;
  let query = queryPlan.query;
  const aggregateFilteredRows = options.aggregateFilteredRows ?? false;
  const diagnosticSink = options.onDiagnostic as
    PretableRowIntegrityDiagnosticSink<TRowId> | undefined;
  /**
   * Per-model row-slot allocator — mutable instance state, like
   * `nextSourceOrder`. Every record-creating path below threads it so a row's
   * slot is assigned exactly once, at ingest, and released exactly once, on
   * permanent removal.
   */
  const slots = createSlotAllocator();
  const initialRows = options.rows;
  let publishedRows = rememberRows(initialRows);
  const input = {
    rows: initialRows,
    getRowId,
    queryPlan,
    grouped: query.rowGroups.length > 0,
    slots,
    instrumentation,
  };
  const synchronousStore = cooperative ? undefined : buildRowStore(input);
  const initialStore =
    synchronousStore ?? (yield* buildInitialRowStoreCooperatively(input));
  const initialExpansion = createExpansionRoot(options.initialExpansion);
  let visible: RevisionRoot<TRow, TRowId, TColumns>["visible"];
  let visibleSlots: RevisionRoot<TRow, TRowId, TColumns>["visibleSlots"];
  if (synchronousStore) {
    visible = createVisibleIndex(
      synchronousStore.records,
      queryPlan,
      aggregateFilteredRows,
      initialExpansion.overrides,
      { initialBuild: true },
    );
    visibleSlots =
      queryPlan.query.rowGroups.length > 0
        ? EMPTY_MEMBERSHIP
        : membershipFromFlatTree(visible.rows, slots.capacity);
  } else {
    ({ visible, visibleSlots } = yield* buildInitialVisibleIndexCooperatively(
      initialStore.recordsBySlot,
      slots.capacity,
      queryPlan,
      aggregateFilteredRows,
      initialExpansion.overrides,
    ));
  }
  let root: RevisionRoot<TRow, TRowId, TColumns> = Object.freeze({
    revision: 0,
    parentRevision: null,
    rows: initialStore.rows,
    sourceOrder: initialStore.sourceOrder,
    recordsBySlot: initialStore.recordsBySlot,
    slotCapacity: slots.capacity,
    visibleSlots,
    visible,
    queryPlan,
    expansion: initialExpansion,
    cause: Object.freeze({ kind: "initial" as const }),
  });
  // A retired presentation cannot certify any visible output. Keep the resident
  // source for the next candidate, but expose no reads into the old membership.
  let withheld = false;
  let purgeText = false;
  let grantRejected = false;
  let sourceRejected = false;
  const unavailable = () =>
    sourceRejected ||
    grantRejected ||
    withheld ||
    (queryPlan.quickFilterBinding !== undefined &&
      queryPlan.quickFilterBinding !== binding);
  const modelIdentity = Object.freeze({});
  let savedRevision = 0;
  const snapshotForRoot = (): PretableRowModelState<
    TRow,
    TRowId,
    TColumns
  >["snapshot"] => {
    const result = createSnapshot(
      root,
      instrumentation,
      modelIdentity,
      savedRevision,
    );
    if (unavailable()) {
      const none = () => undefined;
      const masked = Object.freeze({
        revision: root.revision,
        sourceRowCount: result.sourceRowCount,
        visibleRowCount: 0,
        visibleDataRowCount: 0,
        query: grant && !purgeText ? result.query : withoutText(result.query),
        expansion: result.expansion,
        aggregateColumnIds: result.aggregateColumnIds,
        getSummary: none,
        rowAt: none,
        range: () => [],
        indexOf: () => -1,
        dataIndexOf: () => -1,
        dataRowAt: none,
        firstDataRow: none,
        lastDataRow: none,
        nextDataRow: none,
        previousDataRow: none,
        parentGroupOf: none,
        nearestVisibleRef: none,
        isGroupExpanded: () => false,
      });
      instrumentation?.snapshotRoots.set(masked, root);
      return masked;
    }
    if (!grant) return result;
    const sourceRows = root.rows;
    const enabled = Object.freeze({
      ...result,
      ɵhasSourceRow: (rowId: TRowId) => sourceRows.get(rowId) !== undefined,
      matchingRowCount:
        getGroupIndex(root.visible)?.counts.data ?? result.visibleDataRowCount,
      ...(queryPlan.quickFilterBinding
        ? { ɵquickFilterScope: queryPlan.quickFilterBinding.scope }
        : {}),
    });
    instrumentation?.snapshotRoots.set(enabled, root);
    return enabled;
  };
  function withoutText(
    current: PretableQueryFor<TColumns>,
  ): PretableQueryFor<TColumns> {
    return Object.freeze({
      filters: current.filters,
      sort: current.sort,
      rowGroups: current.rowGroups,
    });
  }
  // Revocation purges the text immediately, before the cooperative Clear
  // commits. Superseding schema changes must never recapture that old text.
  const desiredQuery = () =>
    requested ?? (purgeText ? withoutText(query) : query);
  let snapshot = snapshotForRoot();
  let state: PretableRowModelState<TRow, TRowId, TColumns> = Object.freeze({
    snapshot,
    status: READY,
  });
  let disposed = false;
  let history: ModelHistoryBinding<TRow, TRowId> | undefined;
  let activeMutation: PretableRowModelOperation | undefined;
  let nextSourceOrder = initialStore.rows.size;
  let nextTransitionId = 1;
  let activeTransition: ActiveTransition<TRow, TRowId, TColumns> | undefined;
  const summaryLeases = new Map<PretableSummaryScope, number>();
  const requestedSummaryScopes = (): PretableSummaryScope[] =>
    (["all", "filtered"] as const).filter(
      (scope) => (summaryLeases.get(scope) ?? 0) > 0,
    );
  let summaryAcquisition:
    | {
        plan: CompiledQuery<TColumns>;
        key: string;
        rebase: RevisionRoot<TRow, TRowId, TColumns> | undefined;
        build: ReturnType<typeof createSummaryBuild<TRow, TRowId, TColumns>>;
        cancel?: () => void;
      }
    | undefined;
  let cancelSummaryRetry: (() => void) | undefined;
  const cancelSummaryAcquisition = () => {
    try {
      cancelSummaryRetry?.();
    } catch {
      /* advisory cleanup */
    }
    cancelSummaryRetry = undefined;
    const pending = summaryAcquisition;
    summaryAcquisition = undefined;
    try {
      pending?.cancel?.();
    } catch {
      /* advisory cleanup */
    }
  };
  const listeners = new Set<() => void>();
  let sourceListeners: Set<() => void> | undefined;
  const changeJournal = createChangeJournal<TRowId>(
    options.changeJournalCapacity,
  );
  const sortFastPathRowLimit =
    options.ɵsortFastPathRowLimit ?? SORT_FAST_PATH_ROW_LIMIT_DEFAULT;
  const filterFastPathRowLimit =
    options.ɵfilterFastPathRowLimit ?? FILTER_FAST_PATH_ROW_LIMIT_DEFAULT;
  const transitionRuntime = createCooperativeTransitionRuntime({
    scheduler: options.transitionScheduler,
    now: options.transitionClock,
    budgetMs: options.transitionBudgetMs,
    maxUnitsPerSlice: options.transitionMaxUnitsPerSlice,
    instrumentation,
  });
  const canPivot = () =>
    !disposed &&
    !unavailable() &&
    !query.quickFilterText &&
    !requested?.quickFilterText &&
    filterAuthority === "engine" &&
    sortAuthority === "engine" &&
    hasLocalAuthority(root.queryPlan);
  let pivot: ReturnType<typeof createPivotSession> | undefined;
  const distinctValues = createDistinctValueManager({
    getRoot: () => root,
    getDerivations: () => derivations as readonly unknown[],
    runtime: transitionRuntime,
    cacheCapacity: options.distinctValueCacheCapacity,
  });

  const assertCommandAllowed = (operation: PretableRowModelOperation): void => {
    if (activeMutation !== undefined) {
      throw new PretableReentrantMutationError(operation, activeMutation);
    }
    if (disposed) throw new PretableDisposedModelError(operation);
  };
  const guarded = <T>(
    operation: PretableRowModelOperation,
    action: () => T,
  ): T => {
    assertCommandAllowed(operation);
    activeMutation = operation;
    try {
      return action();
    } catch (error) {
      const reentrant = findPretableReentrantMutationError(error);
      if (reentrant !== undefined) throw reentrant;
      throw error;
    } finally {
      activeMutation = undefined;
    }
  };
  const rebuildingStatus = (
    transition: ActiveTransition<TRow, TRowId, TColumns>,
  ) =>
    Object.freeze({
      kind: "rebuilding" as const,
      transitionId: transition.id,
      completedRows: transition.candidate.completedRows,
      totalRows: transition.candidate.totalRows,
    });
  const commit = (
    next: RevisionRoot<TRow, TRowId, TColumns>,
    status = activeTransition === undefined
      ? READY
      : rebuildingStatus(activeTransition),
  ): void => {
    const changed = next.revision !== root.revision;
    // Disclosure copies the previous revision cause but shares its records.
    if (
      next.cause.kind === "set-rows" &&
      next.recordsBySlot !== root.recordsBySlot
    )
      savedRevision++;
    root = next;
    snapshot = snapshotForRoot();
    state = Object.freeze({ snapshot, status });
    if (changed) pivot?.invalidate();
  };
  const wake = (subscribers: Set<() => void>): void => {
    for (const listener of Array.from(subscribers)) {
      try {
        listener();
      } catch {
        // One consumer must not prevent the remaining subscribers from waking.
      }
    }
  };
  const notify = () => wake(listeners);
  const changesHistorySchema = (next: PretableDerivationsFor<TColumns>) => {
    if (!history || next === derivations) return false;
    // Derivations are captured data at this point. Only column identity and
    // value semantics matter for replay, never sort or aggregate behavior.
    type Schema = readonly { id: string; type: string; accessor: unknown }[];
    const before = derivations as Schema;
    const after = next as Schema;
    return (
      before.length !== after.length ||
      before.some((column, index) => {
        const other = after[index]!;
        return (
          column.id !== other.id ||
          column.type !== other.type ||
          !sameAccessor(column.accessor, other.accessor)
        );
      })
    );
  };
  const publishCommittedRoot = (
    committedRoot: RevisionRoot<TRow, TRowId, TColumns>,
    previousRevision: number,
    revision: number,
    // Only the sort-only fast path may pass "reorder" (the one commit that
    // provably changes order and nothing else) and only the filter-only
    // fast path may pass "refilter" (membership changed, surviving order
    // and identities intact). Every other publisher keeps the plain
    // barrier default.
    barrierReason: "bulk-replace" | "reorder" | "refilter" = "bulk-replace",
  ): void => {
    cancelSummaryAcquisition();
    const barrier = changesHistorySchema(committedRoot.queryPlan.derivations);
    queryPlan = committedRoot.queryPlan;
    query = committedRoot.queryPlan.query;
    requested = undefined;
    withheld = false;
    purgeText = false;
    derivations = committedRoot.queryPlan.derivations;
    commit(committedRoot, READY);
    // Every publisher goes through this one recipe. On a sort-only change
    // the distinct publish is structurally a no-op (distinct-value cache
    // keys hash filter/column/population semantics, never sort); on a
    // filter-only change it is LOAD-BEARING — filters are part of those
    // cache keys, so the new root must reach the manager here.
    distinctValues.publishTransitionRoot(committedRoot);
    changeJournal.appendBarrier(previousRevision, revision, barrierReason);
    if (barrier) history?.controller.barrier();
  };
  const transitionError = (
    error: unknown,
    operation: "set-query" | "set-derivations",
  ): PretableRowModelError => {
    const remapped = remapOperationError(error, operation);
    return remapped instanceof PretableRowModelError
      ? remapped
      : new PretableRowModelError(
          "derivation-failed",
          `The ${operation} transition failed.`,
          { operation, cause: remapped },
        );
  };
  const cancelActiveTransition = (
    reason: PretableTransitionCancellationReason,
  ): ActiveTransition<TRow, TRowId, TColumns> | undefined => {
    const transition = activeTransition;
    if (transition === undefined) return undefined;
    activeTransition = undefined;
    const cancelScheduled = transition.cancelScheduled;
    transition.cancelScheduled = undefined;
    try {
      cancelScheduled?.();
    } catch {
      // Scheduler cancellation is best-effort; model ownership still releases.
    }
    transition.summaryBuild = undefined;
    transition.candidate.release();
    transition.reject(
      new PretableTransitionCancelledError(transition.id, reason),
    );
    return transition;
  };
  const failTransition = (
    transition: ActiveTransition<TRow, TRowId, TColumns>,
    error: unknown,
  ): void => {
    if (activeTransition !== transition) return;
    activeTransition = undefined;
    const cancelScheduled = transition.cancelScheduled;
    transition.cancelScheduled = undefined;
    try {
      cancelScheduled?.();
    } catch {
      // Preserve the transition failure rather than a scheduler cleanup error.
    }
    transition.summaryBuild = undefined;
    transition.candidate.release();
    const typed =
      findPretableReentrantMutationError(error) ??
      transitionError(error, transition.operation);
    state = Object.freeze({
      snapshot,
      status: Object.freeze({
        kind: "error" as const,
        transitionId: transition.id,
        error: typed,
      }),
    });
    transition.reject(typed);
  };
  const scheduleTransition = (
    transition: ActiveTransition<TRow, TRowId, TColumns>,
  ): void => {
    transition.cancelScheduled = transitionRuntime.scheduler.schedule(() => {
      if (disposed || activeTransition !== transition) return;
      let changed = false;
      try {
        changed = guarded(transition.operation, () => {
          transition.cancelScheduled = undefined;
          return runTransitionSlice(transition);
        });
      } catch (error) {
        failTransition(transition, error);
        changed = true;
      }
      if (changed) notify();
    });
  };
  const runTransitionSlice = (
    transition: ActiveTransition<TRow, TRowId, TColumns>,
  ): boolean => {
    if (activeTransition !== transition || disposed) return false;
    try {
      const scopes = requestedSummaryScopes();
      const key = scopes.join(",");
      if (transition.summaryScopesKey !== key) {
        transition.summaryScopesKey = key;
        transition.summaryBuild = scopes.length
          ? createSummaryBuild(
              root,
              transition.summaryPlan,
              scopes,
              instrumentation,
              { matchesSlot: transition.candidate.matchesSlot },
            )
          : undefined;
      }
      const complete = runCooperativeTransitionSlice(
        transitionRuntime,
        () => {
          if (!transition.candidate.step()) return false;
          return transition.summaryBuild?.step() ?? true;
        },
        !!(
          transition.summaryPlan.quickFilterBinding ||
          queryPlan.quickFilterBinding
        ),
      );
      if (activeTransition !== transition || disposed) return false;
      if (!complete) {
        state = Object.freeze({
          snapshot,
          status: rebuildingStatus(transition),
        });
        scheduleTransition(transition);
        return true;
      }

      const previousRevision = root.revision;
      const revision = previousRevision + 1;
      const committedRoot = Object.freeze({
        ...transition.candidate.finish(revision),
        summaries: transition.summaryBuild?.finish(),
      });
      activeTransition = undefined;
      const cancelScheduled = transition.cancelScheduled;
      transition.cancelScheduled = undefined;
      try {
        cancelScheduled?.();
      } catch {
        // Successful publication cannot be rolled back by advisory cleanup.
      }
      publishCommittedRoot(committedRoot, previousRevision, revision);
      transition.summaryBuild = undefined;
      transition.candidate.release();
      transition.resolve(revision);
      return true;
    } catch (error) {
      failTransition(transition, error);
      return true;
    }
  };
  const startTransition = (
    id: number,
    operation: "set-query" | "set-derivations",
    nextPlan: CompiledQuery<TColumns>,
  ): ActiveTransition<TRow, TRowId, TColumns> => {
    cancelActiveTransition("superseded");
    let resolve!: (revision: number) => void;
    let reject!: (error: unknown) => void;
    const finished = new Promise<number>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    // Mark internal lifecycle rejection as observed without changing the
    // original promise returned to callers or its await/rejection semantics.
    void finished.catch(() => undefined);
    const transition: ActiveTransition<TRow, TRowId, TColumns> = {
      id,
      operation,
      candidate: createCooperativeTransitionCandidate({
        captured: root,
        queryPlan: nextPlan,
        aggregateFilteredRows,
        operation,
        instrumentation,
      }),
      summaryPlan: nextPlan,
      // Build lazily inside runTransitionSlice's error boundary, after the
      // transition owns status and its promise. Custom init may throw.
      summaryScopesKey: "",
      summaryBuild: undefined,
      finished,
      resolve,
      reject,
      cancelScheduled: undefined,
    };
    activeTransition = transition;
    state = Object.freeze({ snapshot, status: rebuildingStatus(transition) });
    runTransitionSlice(transition);
    return transition;
  };
  const appendTransitionDelta = (
    target: RevisionRoot<TRow, TRowId, TColumns>,
    affectedRowIds: readonly TRowId[],
  ): void => {
    if (summaryAcquisition) {
      if (
        summaryAcquisition.rebase !== undefined ||
        summaryAcquisition.plan !== target.queryPlan
      ) {
        summaryAcquisition.plan = target.queryPlan;
        // Row publication is past draft validation. Defer custom init to
        // the acquisition slice instead of running consumer code here.
        summaryAcquisition.rebase = target;
      } else summaryAcquisition.build.append(target, affectedRowIds);
    }
    activeTransition?.summaryBuild?.append(target, affectedRowIds);
    activeTransition?.candidate.append(
      Object.freeze({
        target,
        affectedRowIds: Object.freeze([...affectedRowIds]),
      }),
    );
  };
  const cancelTransitionHandle = (
    id: number,
    operation: "set-query" | "set-derivations",
  ): void => {
    const cancelled = guarded(operation, () => {
      if (activeTransition?.id !== id) return false;
      cancelActiveTransition("cancelled");
      requested = undefined;
      state = Object.freeze({ snapshot, status: READY });
      return true;
    });
    if (cancelled) notify();
  };
  const applyExpansionDefault = (
    operation: "set-expansion-default" | "expand-all" | "collapse-all",
    policy: PretableExpansionDefault,
    expansionOptions?: { readonly preserveOverrides?: boolean },
  ): PretableMutationResult<TRowId> => {
    try {
      const prepared = guarded(operation, () => {
        const previousRoot = root;
        const nextPolicy = Object.freeze({
          ...policy,
        }) as PretableExpansionDefault;
        const preserve = expansionOptions?.preserveOverrides === true;
        const samePolicy =
          JSON.stringify(previousRoot.expansion.default) ===
          JSON.stringify(nextPolicy);
        if (
          samePolicy &&
          (preserve || previousRoot.expansion.overrides.size === 0)
        ) {
          return {
            result: mutationResult<TRowId>(
              previousRoot.revision,
              previousRoot.revision,
            ),
            notify: false,
          };
        }
        let groups = getGroupIndex(previousRoot.visible);
        if (!preserve && groups !== undefined) {
          for (const [groupId] of previousRoot.expansion.overrides.entries()) {
            groups = setGroupOverride(groups, groupId, undefined, operation);
          }
        }
        const overrides = preserve
          ? previousRoot.expansion.overrides
          : createPersistentMap<PretableGroupId, boolean>();
        const expansion = Object.freeze({
          default: nextPolicy,
          overrides,
          state: Object.freeze({
            default: nextPolicy,
            overrideCount: overrides.size,
          }),
        });
        const revision = previousRoot.revision + 1;
        const committedRoot = Object.freeze({
          ...previousRoot,
          revision,
          parentRevision: previousRoot.revision,
          visible:
            groups === undefined
              ? previousRoot.visible
              : attachGroupIndex(previousRoot.visible.rows, groups),
          expansion,
        });
        appendTransitionDelta(committedRoot, []);
        commit(committedRoot);
        changeJournal.appendBarrier(previousRoot.revision, revision);
        return {
          result: mutationResult<TRowId>(previousRoot.revision, revision),
          notify: true,
        };
      });
      if (prepared.notify) notify();
      return prepared.result;
    } catch (error) {
      throw remapOperationError(error, operation);
    }
  };

  const reportSummaryFailure = (error: unknown): void => {
    if (activeTransition === undefined)
      state = Object.freeze({
        snapshot,
        status: Object.freeze({
          kind: "error",
          transitionId: nextTransitionId++,
          error: transitionError(error, "set-derivations"),
        }),
      });
  };

  // An unfiltered committed plan has no binding. Check the live grant at
  // acquisition (including rows-mode replacements), not the original options.
  const buildAcquiredSummaries = (
    source: RevisionRoot<TRow, TRowId, TColumns>,
    scopes: readonly PretableSummaryScope[],
  ) =>
    createSummaryBuild(source, source.queryPlan, scopes, instrumentation, {
      quickFilterEnabled: grant !== undefined && state.status.kind === "ready",
      immutableBatchRows: immutableBatchRows && state.status.kind === "ready",
    });

  const restartSummaryAcquisition = (): void => {
    const scopes = requestedSummaryScopes();
    const key = scopes.join(",");
    if (
      summaryAcquisition?.key === key &&
      summaryAcquisition.plan === root.queryPlan
    )
      return;
    if (scopes.every((scope) => root.summaries?.results[scope] !== undefined)) {
      cancelSummaryAcquisition();
      return;
    }
    const previousAcquisition = summaryAcquisition;
    const pending = {
      plan: root.queryPlan,
      key,
      rebase: undefined as RevisionRoot<TRow, TRowId, TColumns> | undefined,
      build: buildAcquiredSummaries(root, scopes),
      cancel: undefined as (() => void) | undefined,
    };
    summaryAcquisition = pending;
    const advance = (): void => {
      if (disposed || summaryAcquisition !== pending) return;
      if (pending.rebase !== undefined) {
        pending.build = buildAcquiredSummaries(
          pending.rebase,
          requestedSummaryScopes(),
        );
        pending.rebase = undefined;
      }
      if (
        runCooperativeTransitionSlice(transitionRuntime, () =>
          pending.build.step(),
        )
      ) {
        const previous = root;
        const next = Object.freeze({
          ...root,
          revision: root.revision + 1,
          parentRevision: root.revision,
          summaries: retainSummaryScopes(
            pending.build.finish(),
            requestedSummaryScopes(),
          ),
        });
        summaryAcquisition = undefined;
        appendTransitionDelta(next, []);
        commit(next);
        changeJournal.appendChanges(
          previous.revision,
          next.revision,
          Object.freeze([]),
        );
      } else
        pending.cancel = transitionRuntime.scheduler.schedule(() => {
          if (disposed || summaryAcquisition !== pending) return;
          try {
            guarded("set-derivations", advance);
          } catch (error) {
            cancelSummaryAcquisition();
            reportSummaryFailure(error);
          }
          notify();
        });
    };
    try {
      advance();
    } catch (error) {
      try {
        pending.cancel?.();
      } catch {
        /* advisory cleanup */
      }
      summaryAcquisition = previousAcquisition;
      throw error;
    }
    try {
      previousAcquisition?.cancel?.();
    } catch {
      /* advisory cleanup */
    }
  };

  const transact = (
    transaction: PretableTransaction<TRow, TRowId>,
    replacements?: PretableHistoryBatch<TRow, TRowId>["rows"],
    validate?: () => void,
  ) => {
    const previousRoot = root;
    const external = replacements
      ? undefined
      : history?.prepareExternalChange();
    const drafted = applyFlatTransactionDraft({
      applicationRows: replacements !== undefined && !history,
      trackChange: external?.track,
      root: previousRoot,
      transaction,
      replacements,
      getRowId,
      queryPlan,
      nextSourceOrder,
      slots,
      instrumentation,
    });
    const result = mutationResult<TRowId>(
      previousRoot.revision,
      drafted.effective ? previousRoot.revision + 1 : previousRoot.revision,
      drafted,
      drafted.issues,
    );
    if (!drafted.effective) {
      return { result, notify: false, diagnostics: drafted.diagnostics };
    }
    const committedRoot: RevisionRoot<TRow, TRowId, TColumns> = Object.freeze({
      revision: result.revision,
      parentRevision: previousRoot.revision,
      rows: drafted.rows,
      summaries: drafted.summaries,
      sourceOrder: drafted.sourceOrder,
      recordsBySlot: drafted.recordsBySlot,
      // Commit-time capacity (see the setRows commit above).
      slotCapacity: slots.capacity,
      visibleSlots: drafted.visibleSlots,
      visible: drafted.visible,
      queryPlan,
      expansion: previousRoot.expansion,
      cause: Object.freeze({ kind: "set-rows" as const }),
    });
    const distinctCommit = distinctValues.prepareCommit(
      committedRoot,
      drafted.affectedRowIds,
      "apply-transaction",
    );
    // Distinct-value accessors are the final user derivations. Recheck
    // the policy here before the callback-free publication sequence.
    validate?.();
    publishedRows = undefined;
    nextSourceOrder = drafted.nextSourceOrder;
    appendTransitionDelta(committedRoot, drafted.affectedRowIds);
    commit(committedRoot);
    distinctValues.publishCommit(
      distinctCommit,
      committedRoot,
      drafted.affectedRowIds,
    );
    changeJournal.appendChanges(
      previousRoot.revision,
      committedRoot.revision,
      drafted.operations,
    );
    if (drafted.removed) history?.controller.barrier();
    else external?.commit();
    return { result, notify: true, diagnostics: drafted.diagnostics };
  };

  const invalidateBinding = () => {
    binding?.retire();
    binding = undefined;
    if (query.quickFilterText || requested?.quickFilterText) {
      withheld = true;
      cancelActiveTransition("superseded");
      // A lease scans the committed plan. Pending text alone cannot
      // invalidate that work, and a replacement grant may never rerun it.
      if (query.quickFilterText) cancelSummaryAcquisition();
      distinctValues.invalidateFiltered();
    }
  };
  const refresh = () => {
    snapshot = snapshotForRoot();
    state = Object.freeze({
      snapshot,
      status: activeTransition ? rebuildingStatus(activeTransition) : READY,
    });
  };
  const capabilityFor = (current: Grant): Capability =>
    Object.freeze({
      grant: current,
      get requestedQuery() {
        if (disposed || current !== grant) return emptyQuery<TColumns>();
        return desiredQuery();
      },
      bind(nextOwner: object, presentation: Parameters<Capability["bind"]>[1]) {
        const changed = guarded("set-query", () => {
          if (grant !== current || !nextOwner || (owner && owner !== nextOwner))
            throw new TypeError("Quick Filter already has a presentation.");
          if (filterAuthority !== "engine" || sortAuthority !== "engine")
            throw new TypeError("Quick Filter requires local authority.");
          if (binding && binding.scope === presentation.scope) return false;
          // Rows mode retries a new or replaced reader at schema commit.
          // An interim presentation cannot certify that reader against the
          // old schema and must not cancel the transition making it available.
          if (
            rowsOwner &&
            activeTransition?.operation === "set-derivations" &&
            !binding?.readers.length
          )
            return false;
          // Once this owner changes presentation, even a rejected replacement
          // must retire the old readers before another source write can run.
          invalidateBinding();
          refresh();
          try {
            binding = createBinding(
              current,
              presentation,
              derivations as readonly { id: string; accessor: unknown }[],
            );
          } catch {
            return new TypeError("Invalid Quick Filter presentation.");
          }
          owner = nextOwner;
          return true;
        });
        if (changed instanceof Error) {
          notify();
          throw changed;
        }
        if (!changed) return;
        // The retained root predates the rejected replacement. A new
        // presentation can be registered, but must not scan that root.
        if (sourceRejected) {
          notify();
          return;
        }
        const target = desiredQuery();
        // A scope change also cancels a pending Clear. Its empty predicate
        // can run even if the new presentation has no eligible columns.
        if (
          target.quickFilterText
            ? binding?.readers.length
            : query.quickFilterText
        ) {
          try {
            model.setQuery(target);
          } catch {
            state = Object.freeze({
              snapshot,
              status: Object.freeze({
                kind: "error",
                transitionId: nextTransitionId++,
                error: new PretableRowModelError(
                  "derivation-failed",
                  "Quick Filter unavailable.",
                  { operation: "set-query" },
                ),
              }),
            });
            notify();
          }
        } else notify();
      },
      detach(previousOwner: object) {
        if (disposed || grant !== current || owner !== previousOwner) return;
        guarded("set-query", () => {
          invalidateBinding();
          owner = rowsOwner;
          refresh();
        });
        notify();
      },
    });
  let capability = grant && capabilityFor(grant);
  function publishRows(immutableBatch: boolean) {
    return (nextRows: readonly TRow[]): PretableMutationResult<TRowId> => {
      try {
        const prepared = guarded("set-rows", () => {
          let readId = getRowId;
          if (immutableBatch && !history && !sourceRejected) {
            const previous = publishedRows?.deref();
            const batch =
              previous && batchReplacements(previous, nextRows, root, getRowId);
            if (batch instanceof Map) {
              readId = (row) => batch.get(row) ?? getRowId(row);
            } else if (batch) {
              return transact(Object.create(null), batch);
            }
          }
          const previousRoot = root;
          let nextPlan = queryPlan;
          let drafted = replaceFlatRowsDraft({
            root: previousRoot,
            rows: nextRows,
            getRowId: readId,
            queryPlan: nextPlan,
            nextSourceOrder,
            slots,
            instrumentation,
          });
          const pendingDiagnostics = drafted.diagnostics;
          if (drafted.sameReferenceMutation) {
            nextPlan = compileQuery({
              derivations,
              query,
              quickFilterBinding: queryPlan.quickFilterBinding,
              filterAuthority,
              sortAuthority,
            });
            /*
             * The recompile is a plan swap, so the fresh plan's sort-key
             * store must be filled for every surviving row — rows the draft
             * re-evaluates get overwritten with recomputed values right
             * after, and untouched rows carry their previous keys. Without
             * this, records carried into the committed root would be
             * unresolvable under the root's own plan.
             */
            for (const [, record] of previousRoot.rows.entries()) {
              fillSortKeysFromPrevious(
                nextPlan,
                queryPlan,
                record as never,
                instrumentation,
              );
            }
            drafted = replaceFlatRowsDraft({
              root: previousRoot,
              rows: nextRows,
              getRowId,
              queryPlan: nextPlan,
              nextSourceOrder,
              acceptSameReferenceMutation: true,
              slots,
              instrumentation,
            });
            if (drafted.effective) {
              /*
               * The draft's visible index reuses trees whose comparators
               * captured the RETIRED plan, and that plan's store still holds
               * the pre-mutation keys for every in-place-mutated row object.
               * Rebuild the index under the fresh plan so every entry is
               * re-decorated with keys from the store that actually saw the
               * mutation. The draft emits no per-row operations, so the
               * rebuild is journal-invisible.
               */
              const records: RowRecord<TRow, TRowId, TColumns>[] = [];
              // `range(0, size)`, not `entries()` — a full walk into an
              // array (see `iterateEntries`).
              for (const entry of drafted.sourceOrder.range(
                0,
                drafted.sourceOrder.size,
              )) {
                const record = drafted.rows.get(entry.rowId);
                if (record !== undefined) records.push(record);
              }
              const rebuiltVisible = createVisibleIndex(
                records,
                nextPlan,
                aggregateFilteredRows,
                previousRoot.expansion.overrides,
              );
              drafted = {
                ...drafted,
                visible: rebuiltVisible,
                // The rebuilt index resolves the same membership (same rows,
                // same query, fresh plan), but derive the bitset from the
                // tree that ships rather than carrying the draft's — the two
                // must never be allowed to drift.
                visibleSlots:
                  nextPlan.query.rowGroups.length > 0
                    ? EMPTY_MEMBERSHIP
                    : membershipFromFlatTree(
                        rebuiltVisible.rows,
                        slots.capacity,
                      ),
              };
            }
          }
          if (!drafted.effective) {
            history?.controller.barrier();
            return {
              result: mutationResult<TRowId>(
                previousRoot.revision,
                previousRoot.revision,
                drafted,
              ),
              notify: false,
              diagnostics: Object.freeze(
                [],
              ) as readonly PretableRowIntegrityDiagnostic<TRowId>[],
            };
          }
          const previousRevision = previousRoot.revision;
          const committedRoot: RevisionRoot<TRow, TRowId, TColumns> =
            Object.freeze({
              revision: previousRevision + 1,
              parentRevision: previousRevision,
              rows: drafted.rows,
              summaries: drafted.summaries,
              sourceOrder: drafted.sourceOrder,
              recordsBySlot: drafted.recordsBySlot,
              // Commit-time capacity: nothing between the draft and this
              // commit allocates, so this is the capacity the vector above
              // was built for.
              slotCapacity: slots.capacity,
              visibleSlots: drafted.visibleSlots,
              visible: drafted.visible,
              queryPlan: nextPlan,
              expansion: previousRoot.expansion,
              cause: Object.freeze({ kind: "set-rows" as const }),
            });
          const result = mutationResult<TRowId>(
            previousRevision,
            committedRoot.revision,
            drafted,
          );
          const distinctCommit = distinctValues.prepareCommit(
            committedRoot,
            drafted.affectedRowIds,
            "set-rows",
          );
          queryPlan = nextPlan;
          nextSourceOrder = drafted.nextSourceOrder;
          appendTransitionDelta(committedRoot, drafted.affectedRowIds);
          commit(committedRoot);
          distinctValues.publishCommit(
            distinctCommit,
            committedRoot,
            drafted.affectedRowIds,
          );
          changeJournal.appendBarrier(previousRevision, committedRoot.revision);
          history?.controller.barrier();
          return {
            result,
            notify: true,
            diagnostics: pendingDiagnostics,
          };
        });
        // Install the baseline before callbacks. A subscriber can immediately
        // replace the source again or invalidate it through a transaction.
        publishedRows = rememberRows(nextRows);
        if (sourceRejected) {
          // Even an identity-preserving replacement certifies the input again.
          sourceRejected = false;
          refresh();
          const retry = desiredQuery();
          if (
            (requested ||
              withheld ||
              (queryPlan.quickFilterBinding !== binding &&
                retry.quickFilterText)) &&
            !activeTransition &&
            (!retry.quickFilterText || binding?.readers.length)
          ) {
            model.setQuery(retry);
          } else {
            if (!activeTransition)
              guarded("set-derivations", restartSummaryAcquisition);
            notify();
          }
        } else if (prepared.notify) notify();
        emitDiagnostics(prepared.diagnostics, diagnosticSink);
        return prepared.result;
      } catch (error) {
        // A failed draft leaves the old root intact. Its readers and any
        // candidate scanning it cannot certify the replacement input.
        if (
          !disposed &&
          activeMutation === undefined &&
          ((rowsOwner && grant) ||
            query.quickFilterText ||
            requested?.quickFilterText)
        ) {
          guarded("set-rows", () => {
            sourceRejected = true;
            cancelActiveTransition("superseded");
            cancelSummaryAcquisition();
            distinctValues.invalidateFiltered();
            snapshot = snapshotForRoot();
            state = Object.freeze({
              snapshot,
              status: Object.freeze({
                kind: "error",
                transitionId: nextTransitionId++,
                error: new PretableRowModelError(
                  "derivation-failed",
                  "Quick Filter source unavailable.",
                  { operation: "set-rows" },
                ),
              }),
            });
          });
          notify();
        }
        throw remapSetRowsError(error);
      }
    };
  }
  const publishBatchRows = publishRows(true);
  const model = {
    ɵcreateHistory(options: PretableModelHistoryOptions<TRowId>) {
      if (this !== model)
        throw new TypeError("History requires the original local row model.");
      return guarded("apply-transaction", () => {
        history = bindModelHistory<TRow, TRowId>(
          options,
          {
            model,
            getRow: (id) => root.rows.get(id)?.row,
            getRowId,
            replace: (rows, validate) =>
              transact(Object.create(null), rows, validate).notify,
            write(confirm) {
              // Keep model mutation guarded until history publishes both stacks.
              if (guarded("apply-transaction", confirm)) notify();
            },
            detach: () => {
              history = undefined;
            },
          },
          history,
        );
        return history.controller;
      });
    },
    getState: () => state,
    getColumns: () => columns,
    getRowId,
    acquireSummaryScopes(scopes: readonly PretableSummaryScope[]): () => void {
      assertCommandAllowed("set-derivations");
      const unique = [...new Set(scopes)];
      if (unique.some((scope) => scope !== "all" && scope !== "filtered"))
        throw new TypeError("Unknown summary scope.");
      guarded("set-derivations", () => {
        for (const scope of unique)
          summaryLeases.set(scope, (summaryLeases.get(scope) ?? 0) + 1);
        try {
          restartSummaryAcquisition();
        } catch (error) {
          for (const scope of unique)
            summaryLeases.set(scope, summaryLeases.get(scope)! - 1);
          throw error;
        }
      });
      notify();
      let released = false;
      return () => {
        if (released || disposed) return;
        guarded("set-derivations", () => {
          released = true;
          for (const scope of unique)
            summaryLeases.set(scope, summaryLeases.get(scope)! - 1);
          const retained = retainSummaryScopes(
            root.summaries,
            requestedSummaryScopes(),
          );
          commit(Object.freeze({ ...root, summaries: retained }));
          const requested = requestedSummaryScopes();
          if (summaryAcquisition) {
            summaryAcquisition.build.retainScopes(requested);
            summaryAcquisition.key = requested.join(",");
            if (
              requested.every(
                (scope) => root.summaries?.results[scope] !== undefined,
              )
            )
              cancelSummaryAcquisition();
          } else if (
            requested.some(
              (scope) => root.summaries?.results[scope] === undefined,
            )
          ) {
            // Cleanup never executes consumer aggregates. Retry remaining scopes on a later slice.
            try {
              cancelSummaryRetry?.();
              cancelSummaryRetry = transitionRuntime.scheduler.schedule(() => {
                cancelSummaryRetry = undefined;
                if (disposed) return;
                try {
                  guarded("set-derivations", restartSummaryAcquisition);
                } catch (error) {
                  reportSummaryFailure(error);
                }
                notify();
              });
            } catch (error) {
              reportSummaryFailure(error);
            }
          }
        });
        notify();
      };
    },
    subscribe(listener: () => void) {
      if (disposed) return () => undefined;
      listeners.add(listener);
      let subscribed = true;
      return () => {
        if (!subscribed) return;
        subscribed = false;
        listeners.delete(listener);
      };
    },
    setRows: publishRows(false),
    ɵpublishBatchRows(nextRows: readonly TRow[]): void {
      publishBatchRows(nextRows);
    },
    applyTransaction(transaction: PretableTransaction<TRow, TRowId>) {
      const prepared = guarded("apply-transaction", () =>
        transact(transaction),
      );
      if (prepared.notify) notify();
      emitDiagnostics(prepared.diagnostics, diagnosticSink);
      return prepared.result;
    },
    setQuery(
      nextQuery: PretableQueryFor<TColumns>,
    ): PretableQueryTransition<TColumns> {
      const prepared = guarded("set-query", () => {
        const id = nextTransitionId++;
        const nextPlan = compileQuery({
          derivations,
          query: nextQuery,
          quickFilterBinding: binding,
          previous: queryPlan,
          operation: "set-query",
          filterAuthority,
          sortAuthority,
        });
        if (sourceRejected && nextPlan.query.quickFilterText)
          throw new TypeError("Quick Filter source unavailable.");
        if (grant || purgeText) requested = nextPlan.query;
        if (nextPlan === queryPlan) {
          requested = undefined;
          const superseded =
            cancelActiveTransition("superseded") !== undefined ||
            (!!grant && state.status.kind === "error") ||
            withheld;
          if (withheld) {
            withheld = false;
            purgeText = false;
            refresh();
          } else if (superseded)
            state = Object.freeze({ snapshot, status: READY });
          return {
            transition: Object.freeze({
              id,
              requestedQuery: queryPlan.query,
              finished: Promise.resolve(root.revision),
              cancel: () => cancelTransitionHandle(id, "set-query"),
            }),
            notify: superseded,
          };
        }
        // The two synchronous fast paths share one commit and error shape;
        // they differ only in the rebuild and the barrier reason, and each
        // reason is that path's exclusive promise. "reorder" is the sort
        // path's — the one commit that provably changes order and nothing
        // else. "refilter" is the filter path's — membership changed while
        // surviving rows kept their relative order and identities. Neither
        // may cross over: a "reorder" on a membership change would tell
        // renderers to permute retained rows over a different row set and
        // corrupt their layout, and vice versa.
        //
        // Each path is additionally size-gated (#488): the arc's bar is that
        // no single main-thread block exceeds 50ms, and both sync rebuilds
        // run on the caller's stack with cost bounded by the RESIDENT
        // population (exact for the filter rebuild's bulk verdict pass; an
        // upper bound for the sort rebuild, which sorts the visible set).
        // The count is `root.rows.size`, the committed population — never
        // `slotCapacity` (inflated by churn), and for the filter arm never
        // `visible.rows.size` (a widening filter would dispatch as
        // "small"). Above a path's measured limit the same change falls
        // through to the cooperative transition, which blocks ~0; the gate
        // only ever moves work from sync to cooperative. Grouped queries
        // stay first and never consult the count.
        const residentRowCount = root.rows.size;
        const fastPath =
          queryPlan.quickFilterBinding !== undefined ||
          nextPlan.quickFilterBinding !== undefined ||
          nextPlan.query.rowGroups.length > 0 ||
          requestedSummaryScopes().length > 0
            ? undefined
            : isSortOnlyChange(queryPlan, nextPlan)
              ? residentRowCount <= sortFastPathRowLimit
                ? Object.freeze({
                    rebuild: rebuildRootForSortOnlyChange,
                    barrierReason: "reorder" as const,
                  })
                : undefined
              : isFilterOnlyChange(queryPlan, nextPlan)
                ? residentRowCount <= filterFastPathRowLimit
                  ? Object.freeze({
                      rebuild: rebuildRootForFilterOnlyChange,
                      barrierReason: "refilter" as const,
                    })
                  : undefined
                : undefined;
        if (fastPath !== undefined) {
          cancelActiveTransition("superseded");
          const previousRevision = root.revision;
          const revision = previousRevision + 1;
          let committedRoot: RevisionRoot<TRow, TRowId, TColumns>;
          try {
            committedRoot = fastPath.rebuild({
              captured: root,
              nextPlan,
              revision,
              now: transitionRuntime.now,
              instrumentation,
            });
          } catch (error) {
            // Mirrors failTransition's observable semantics: an error status
            // carrying this transition's id, a rejected `finished`, and the
            // committed root left untouched.
            const typed =
              findPretableReentrantMutationError(error) ??
              transitionError(error, "set-query");
            state = Object.freeze({
              snapshot,
              status: Object.freeze({
                kind: "error" as const,
                transitionId: id,
                error: typed,
              }),
            });
            const finished = Promise.reject(typed);
            void finished.catch(() => undefined);
            return {
              transition: Object.freeze({
                id,
                requestedQuery: nextPlan.query,
                finished,
                cancel: () => cancelTransitionHandle(id, "set-query"),
              }),
              notify: true,
            };
          }
          publishCommittedRoot(
            committedRoot,
            previousRevision,
            revision,
            fastPath.barrierReason,
          );
          return {
            transition: Object.freeze({
              id,
              requestedQuery: nextPlan.query,
              finished: Promise.resolve(revision),
              cancel: () => cancelTransitionHandle(id, "set-query"),
            }),
            notify: true,
          };
        }
        const active = startTransition(id, "set-query", nextPlan);
        return {
          transition: Object.freeze({
            id,
            requestedQuery: nextPlan.query,
            finished: active.finished,
            cancel: () => cancelTransitionHandle(id, "set-query"),
          }),
          notify: true,
        };
      });
      if (prepared.notify) notify();
      return prepared.transition;
    },
    setDerivations(
      nextDerivations: PretableDerivationsFor<TColumns>,
    ): PretableDerivationTransition<TColumns> {
      try {
        const prepared = guarded("set-derivations", () => {
          const id = nextTransitionId++;
          const desired = desiredQuery();
          // Rows-mode reader replacements arrive before the matching React
          // presentation. Capture the new schema once, then withhold results
          // if the old binding cannot safely evaluate it.
          const ownedText = rowsOwner && desired.quickFilterText;
          const capturedPlan = compileQuery({
            derivations: nextDerivations,
            query: desired,
            quickFilterBinding: ownedText ? awaitingBinding : binding,
            operation: "set-derivations",
            filterAuthority,
            sortAuthority,
          });
          if (ownedText && binding?.readers.length) {
            try {
              binding.validate(
                capturedPlan.derivations as readonly {
                  id: string;
                  accessor: unknown;
                }[],
              );
            } catch {
              invalidateBinding();
              refresh();
            }
          }
          const nextPlan = compileQuery({
            derivations: capturedPlan.derivations,
            query: desired,
            quickFilterBinding:
              ownedText && (sourceRejected || !binding?.readers.length)
                ? awaitingBinding
                : binding,
            previous: queryPlan,
            operation: "set-derivations",
            filterAuthority,
            sortAuthority,
          });
          if (nextPlan === queryPlan) {
            const barrier = changesHistorySchema(capturedPlan.derivations);
            const previous = derivations;
            derivations = capturedPlan.derivations;
            // The query plan ignores accessors unused by table operations.
            // A pivot or a prepared file can depend on those same readers.
            const readersChanged =
              (pivot?.attached || sourceListeners?.size) &&
              pivotAccessorsChanged(previous, derivations);
            const pivotChanged = readersChanged && pivot?.attached;
            if (readersChanged && sourceListeners) wake(sourceListeners);
            if (pivotChanged) pivot?.invalidate();
            distinctValues.publishTransitionRoot(root);
            if (barrier) history?.controller.barrier();
            const superseded =
              cancelActiveTransition("superseded") !== undefined;
            if (superseded) state = Object.freeze({ snapshot, status: READY });
            return {
              transition: Object.freeze({
                id,
                requestedDerivations: capturedPlan.derivations,
                finished: Promise.resolve(root.revision),
                cancel: () => cancelTransitionHandle(id, "set-derivations"),
              }),
              notify: superseded || !!pivotChanged,
            };
          }
          const active = startTransition(id, "set-derivations", nextPlan);
          return {
            transition: Object.freeze({
              id,
              requestedDerivations: nextPlan.derivations,
              finished: active.finished,
              cancel: () => cancelTransitionHandle(id, "set-derivations"),
            }),
            notify: true,
          };
        });
        if (prepared.notify) notify();
        return prepared.transition;
      } catch (error) {
        throw remapOperationError(error, "set-derivations");
      }
    },
    setGroupExpanded(groupId: PretableGroupId, expanded: boolean) {
      try {
        const prepared = guarded("set-group-expanded", () => {
          const previousRoot = root;
          const groups = getGroupIndex(previousRoot.visible);
          const group = groups?.groups.get(groupId);
          if (groups === undefined || group === undefined) {
            return {
              result: mutationResult(
                previousRoot.revision,
                previousRoot.revision,
                { ignored: 1 },
                [Object.freeze({ code: "unknown-group-id" as const, groupId })],
              ),
              notify: false,
            };
          }
          const defaultExpanded =
            previousRoot.expansion.default.kind === "expanded" ||
            (previousRoot.expansion.default.kind === "through-depth" &&
              group.depth <= previousRoot.expansion.default.depth);
          const override = expanded === defaultExpanded ? undefined : expanded;
          const current = previousRoot.expansion.overrides.get(groupId);
          const exists = previousRoot.expansion.overrides.has(groupId);
          if (
            (override === undefined && !exists) ||
            (override !== undefined && exists && current === override)
          ) {
            return {
              result: mutationResult(
                previousRoot.revision,
                previousRoot.revision,
              ),
              notify: false,
            };
          }
          const overrides =
            override === undefined
              ? previousRoot.expansion.overrides.delete(groupId)
              : previousRoot.expansion.overrides.set(groupId, override);
          const nextGroups = setGroupOverride(
            groups,
            groupId,
            override,
            "set-group-expanded",
          );
          const expansion = Object.freeze({
            default: previousRoot.expansion.default,
            overrides,
            state: Object.freeze({
              default: previousRoot.expansion.default,
              overrideCount: overrides.size,
            }),
          });
          const revision = previousRoot.revision + 1;
          const committedRoot = Object.freeze({
            ...previousRoot,
            revision,
            parentRevision: previousRoot.revision,
            visible: attachGroupIndex(previousRoot.visible.rows, nextGroups),
            expansion,
          });
          const previousSnapshot = snapshot;
          const nextSnapshot = createFlatSnapshot(committedRoot);
          const operations = expansionChangeOperations(
            previousSnapshot,
            nextSnapshot,
            groupId,
          );
          appendTransitionDelta(committedRoot, []);
          commit(committedRoot);
          changeJournal.appendChanges(
            previousRoot.revision,
            revision,
            operations,
          );
          return {
            result: mutationResult(previousRoot.revision, revision),
            notify: true,
          };
        });
        if (prepared.notify) notify();
        return prepared.result;
      } catch (error) {
        throw remapOperationError(error, "set-group-expanded");
      }
    },
    setExpansionDefault(
      policy: PretableExpansionDefault,
      expansionOptions?: { readonly preserveOverrides?: boolean },
    ) {
      return applyExpansionDefault(
        "set-expansion-default",
        policy,
        expansionOptions,
      );
    },
    expandAll() {
      return applyExpansionDefault("expand-all", { kind: "expanded" });
    },
    collapseAll() {
      return applyExpansionDefault("collapse-all", { kind: "collapsed" });
    },
    changesSince(revision: number) {
      assertCommandAllowed("changes-since");
      return changeJournal.changesSince(revision, root.revision);
    },
    ɵsubscribeColumnSources(listener: () => void) {
      if (!disposed) (sourceListeners ??= new Set()).add(listener);
      return () => {
        sourceListeners?.delete(listener);
      };
    },
    ɵcolumnSources(revision: number, readers: ReadonlyMap<string, unknown>) {
      if (
        disposed ||
        state.status.kind !== "ready" ||
        revision !== root.revision
      )
        return;
      // getColumns() describes the initial presentation. Even a plan-equivalent
      // update can replace an accessor used only by the applied pivot.
      const sources = new Map<
        string,
        { direct: boolean; aggregate?: string }
      >();
      for (const { id, accessor, aggregate } of derivations as readonly {
        id: string;
        accessor: unknown;
        aggregate?: unknown;
      }[]) {
        if (!sameAccessor(accessor, readers.get(id))) continue;
        sources.set(id, {
          direct: isDirectAccessor(id, accessor),
          aggregate:
            aggregate === undefined || typeof aggregate === "string"
              ? aggregate
              : "custom",
        });
      }
      return sources;
    },
    canPivot,
    createPivot(scope: PretablePivotScope) {
      const previous = pivot;
      pivot = undefined;
      previous?.dispose();
      const candidate = createPivotSession(
        {
          runtime: transitionRuntime,
          root: () => root,
          columns: () => derivations,
          local: canPivot,
        },
        scope,
      );
      if (disposed || pivot) candidate.dispose();
      else pivot = candidate;
      return candidate.session;
    },
    distinctValues(
      columnId: string,
      distinctOptions?: Parameters<typeof distinctValues.query>[1],
    ): PretableDistinctValueQuery<unknown> {
      return guarded("distinct-values", () => {
        if (unavailable() && distinctOptions?.population === "filtered")
          throw new TypeError("Quick Filter result unavailable.");
        return distinctValues.query(columnId, distinctOptions);
      });
    },
    dispose(): void {
      if (activeMutation !== undefined) {
        throw new PretableReentrantMutationError("dispose", activeMutation);
      }
      if (disposed) return;
      const current = guarded("dispose", () => {
        cancelSummaryAcquisition();
        summaryLeases.clear();
        cancelActiveTransition("disposed");
        binding?.retire();
        binding = undefined;
        owner = undefined;
        requested = undefined;
        purgeText = true;
        if (query.quickFilterText) {
          snapshot = snapshotForRoot();
          query = withoutText(query);
        }
        distinctValues.dispose(
          new PretableDisposedModelError("distinct-values"),
        );
        changeJournal.clear();
        disposed = true;
        pivot?.dispose();
        pivot = undefined;
        state = Object.freeze({ snapshot, status: DISPOSED });
        history?.controller.dispose();
        if (instrumentation !== undefined)
          instrumentation.currentRevisionRoot = root;
        const captured = Array.from(listeners);
        listeners.clear();
        sourceListeners?.clear();
        return captured;
      });
      for (const listener of current) {
        try {
          listener();
        } catch {
          // Disposal still detaches and wakes every listener exactly once.
        }
      }
    },
  };

  Object.defineProperty(model, "ɵquickFilter", { get: () => capability });
  if (!grant || rowsOwner)
    modelGrantSetters.set(model, (nextOwner, rawGrant, schema) => {
      const previous = desiredQuery();
      const failure = guarded("set-query", () => {
        if (owner && owner !== nextOwner)
          throw new TypeError("Quick Filter already has a presentation.");
        // Authority ends before validation. A rejected replacement must not
        // leave the previous capability or its callbacks reachable by writes.
        invalidateBinding();
        grant = undefined;
        capability = undefined;
        requested = undefined;
        purgeText = !!query.quickFilterText;
        withheld = purgeText;
        try {
          // Rows mode installs access before writing the incoming columns.
          // Check their IDs here. Binding separately checks each reader
          // against the committed derivations before it can read a record.
          if (rawGrant !== undefined)
            grant = captureGrant(rawGrant as Grant, schema ?? derivations);
        } catch {
          grantRejected = true;
          refresh();
          return new TypeError("Invalid Quick Filter grant.");
        }
        grantRejected = false;
        capability = grant && capabilityFor(grant);
        owner = rowsOwner ?? (grant && nextOwner);
        refresh();
      });
      if (failure) {
        notify();
        throw failure;
      }
      if (query.quickFilterText) model.setQuery(withoutText(previous));
      else notify();
    });
  // Construction has no subscribers. Future ingestion diagnostics, if any,
  // are delivered only after the initial immutable state and model exist.
  modelChangeJournals.set(model, changeJournal as ChangeJournal<PretableRowId>);
  modelRevisionCauses.set(model, () => root.cause);
  modelActiveTransitionCandidates.set(model, () => activeTransition?.candidate);
  modelSlotInternals.set(model, () => ({ root: root as never, slots }));
  /*
   * Re-running `setQuery` with the query the model already holds is what makes
   * the flip take effect: the query is unchanged, so nothing reported moves,
   * while the plan differs by authority alone and `semanticallyMatches` now
   * refuses to reuse it. The rebuild is the ordinary cooperative transition,
   * cancellation and status included.
   */
  modelFilterAuthoritySetters.set(model, (authority) => {
    if (disposed || authority === filterAuthority) return;
    if (authority === "external") {
      invalidateBinding();
      purgeText = !!query.quickFilterText;
      requested = undefined;
      refresh();
    }
    filterAuthority = authority;
    pivot?.invalidate();
    const transition = model.setQuery(
      authority === "external" || purgeText ? withoutText(query) : query,
    );
    void transition.finished.catch(() => undefined);
  });
  modelSortAuthoritySetters.set(model, (authority) => {
    if (disposed || authority === sortAuthority) return;
    if (authority === "external") {
      invalidateBinding();
      purgeText = !!query.quickFilterText;
      requested = undefined;
      refresh();
    }
    sortAuthority = authority;
    pivot?.invalidate();
    const transition = model.setQuery(
      authority === "external" || purgeText ? withoutText(query) : query,
    );
    void transition.finished.catch(() => undefined);
  });
  distinctValues.attachModel(model);
  emitDiagnostics(initialStore.diagnostics, diagnosticSink);
  return model as unknown as PretableRowModel<TRow, TRowId, TColumns>;
}
