import type { CompiledQuery } from "./compiled-query";
import type { PretableRowId } from "./column-types";
import type { LocalRowModelInstrumentation } from "./diagnostics";
import { PretableRowModelError } from "./errors";
import type { RowRecord, SourceOrderKey } from "./internal-types";
import {
  createMembership,
  setMembershipBit,
  testMembershipBit,
  type MembershipBitset,
} from "./membership-bitset";
import {
  createCandidateOrderStatisticTree,
  instrumentOrderStatisticTree,
} from "./persistent/order-statistic-tree";
import { createPackedMap } from "./persistent/packed-map";
import {
  createPersistentMap,
  instrumentPersistentMap,
  type PersistentMap,
} from "./persistent/persistent-map";
import type { TransientMap } from "./persistent/transient";
import {
  inspectRowIntegrity,
  type PretableRowIntegrityDiagnostic,
  type RowIntegrityInspection,
} from "./row-integrity";
import type { SlotAllocator } from "./slot-allocator";
import {
  SLOT_VECTOR_CHUNK,
  SlotVectorBuilder,
  slotVectorFromEntries,
  slotVectorGet,
  type SlotVector,
} from "./slot-vector";

export interface BuildRowStoreInput<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
> {
  readonly rows: readonly TRow[];
  readonly getRowId: (row: TRow) => TRowId;
  readonly queryPlan: CompiledQuery<TColumns>;
  readonly previous?: PersistentMap<TRowId, RowRecord<TRow, TRowId, TColumns>>;
  readonly slots: SlotAllocator;
  readonly instrumentation?: LocalRowModelInstrumentation;
}

export interface BuiltRowStore<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
> {
  readonly rows: PersistentMap<TRowId, RowRecord<TRow, TRowId, TColumns>>;
  readonly sourceOrder: ReturnType<typeof createSourceOrderTree<TRowId>>;
  readonly records: readonly RowRecord<TRow, TRowId, TColumns>[];
  /** Slot-indexed view of `records`, sized to the allocator at build time. */
  readonly recordsBySlot: SlotVector<RowRecord<TRow, TRowId, TColumns>>;
  readonly sameReferenceMutation: boolean;
  readonly sameReferenceMutationCount: number;
  readonly diagnostics: readonly PretableRowIntegrityDiagnostic<TRowId>[];
}

export function createSourceOrderTree<TRowId extends PretableRowId>(
  instrumentation?: LocalRowModelInstrumentation,
) {
  return instrumentOrderStatisticTree(
    createCandidateOrderStatisticTree<TRowId, SourceOrderKey<TRowId>, number>(
      {
        getId: (entry) => entry.rowId,
        compare: (left, right) => left.sourceOrder - right.sourceOrder,
        measure: {
          empty: 0,
          fromEntry: () => 1,
          combine: (left, right) => left + right,
        },
      },
      true,
    ),
    instrumentation,
  );
}

function rowsReadError(cause: unknown) {
  return new PretableRowModelError(
    "derivation-failed",
    "The rows input could not be read safely.",
    { operation: "set-rows", cause },
  );
}

function duplicateRowIdError(rowId: PretableRowId) {
  return new PretableRowModelError(
    "duplicate-row-id",
    `Duplicate row ID ${String(rowId)}.`,
    { operation: "set-rows", rowId },
  );
}

function captureRows<TRow extends object>(
  rows: readonly TRow[],
): readonly TRow[] {
  try {
    return Array.from(rows);
  } catch (cause) {
    throw rowsReadError(cause);
  }
}

export function captureRowId<TRow extends object, TRowId extends PretableRowId>(
  row: TRow,
  getRowId: (row: TRow) => TRowId,
): TRowId {
  try {
    const rowId = getRowId(row);
    if (typeof rowId !== "string" && typeof rowId !== "number") {
      throw new TypeError("Row IDs must be strings or numbers.");
    }
    return rowId;
  } catch (cause) {
    throw new PretableRowModelError(
      "derivation-failed",
      "The row ID accessor failed.",
      { operation: "set-rows", cause },
    );
  }
}

function createRowStoreDraft<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(input: BuildRowStoreInput<TRow, TRowId, TColumns>) {
  const mapDraft = instrumentPersistentMap(
    createPersistentMap<TRowId, RowRecord<TRow, TRowId, TColumns>>(),
    input.instrumentation,
  ).asTransient();
  const sourceDraft = createSourceOrderTree<TRowId>(
    input.instrumentation,
  ).asTransient();

  function append(
    row: TRow,
    rowId: TRowId,
    sourceOrder: number,
    inspection: RowIntegrityInspection<TRowId>,
  ) {
    const previous = input.previous?.get(rowId);
    if (input.instrumentation !== undefined)
      input.instrumentation.work.rowsEvaluated += 1;
    // A failed evaluation must not permanently increase slot capacity.
    // Fresh rows use a placeholder until evaluation succeeds.
    const metadata = input.queryPlan.evaluate({
      rowId,
      row: row as never,
      sourceOrder,
      slot: previous !== undefined ? previous.slot : -1,
    }) as unknown as RowRecord<TRow, TRowId, TColumns>["metadata"];
    const slot =
      previous !== undefined ? previous.slot : input.slots.allocate();
    const publicRow =
      previous !== undefined &&
      Object.is(previous.row, row) &&
      previous.sourceOrder === sourceOrder &&
      !inspection.sameReferenceMutation
        ? previous.publicRow
        : Object.freeze({
            kind: "data" as const,
            rowId,
            row,
            sourceIndex: sourceOrder,
            depth: 0,
          });
    const record = Object.freeze({
      rowId,
      row,
      sourceOrder,
      slot,
      metadata,
      publicRow,
      integrity: inspection.integrity,
    });
    mapDraft.set(rowId, record);
    sourceDraft.insertOrReplace(Object.freeze({ rowId, sourceOrder }));
    return record;
  }

  return {
    append,
    finish: () => ({
      rows: mapDraft.freeze(),
      sourceOrder: sourceDraft.freeze(),
    }),
  };
}

/** Builds the canonical persistent store after validating every ID first. */
export function buildRowStore<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  input: BuildRowStoreInput<TRow, TRowId, TColumns>,
): BuiltRowStore<TRow, TRowId, TColumns> {
  const captured = captureRows(input.rows);
  const ids: TRowId[] = [];
  const seen = new Set<TRowId>();
  for (const row of captured) {
    const rowId = captureRowId(row, input.getRowId);
    if (seen.has(rowId)) throw duplicateRowIdError(rowId);
    seen.add(rowId);
    ids.push(rowId);
  }

  const inspections = captured.map((row, index) => {
    const rowId = ids[index]!;
    const previous = input.previous?.get(rowId);
    return inspectRowIntegrity(
      row,
      rowId,
      previous?.integrity,
      previous !== undefined && Object.is(previous.row, row),
    );
  });
  const sameReferenceMutation = inspections.some(
    (inspection) => inspection.sameReferenceMutation,
  );

  const draft = createRowStoreDraft(input);
  const records: RowRecord<TRow, TRowId, TColumns>[] = [];
  for (let index = 0; index < captured.length; index += 1) {
    records.push(
      draft.append(captured[index]!, ids[index]!, index, inspections[index]!),
    );
  }
  if (input.previous !== undefined) {
    for (const [rowId, record] of input.previous.entries()) {
      if (!seen.has(rowId)) input.slots.release(record.slot);
    }
  }
  return {
    ...draft.finish(),
    records: Object.freeze(records),
    recordsBySlot: slotVectorFromEntries(
      records.map((record) => [record.slot, record] as const),
      input.slots.capacity,
    ),
    sameReferenceMutation,
    sameReferenceMutationCount: inspections.filter(
      (inspection) => inspection.sameReferenceMutation,
    ).length,
    diagnostics: Object.freeze(
      inspections.flatMap((inspection) =>
        inspection.diagnostic === undefined ? [] : [inspection.diagnostic],
      ),
    ),
  };
}

/**
 * Initial ingest with a fresh allocator. Keep the same validation barriers as
 * buildRowStore, including reading the entire input before calling getRowId.
 * Each pass can pause after a single row, and finishing only hands off roots.
 */
export function* buildInitialRowStoreCooperatively<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  input: Omit<BuildRowStoreInput<TRow, TRowId, TColumns>, "previous"> & {
    readonly grouped: boolean;
  },
): Generator<
  "validating" | "evaluating",
  Pick<
    BuiltRowStore<TRow, TRowId, TColumns>,
    "rows" | "sourceOrder" | "recordsBySlot" | "diagnostics"
  >
> {
  const captured = new SlotVectorBuilder<TRow>(0);
  let count = 0;
  try {
    for (const row of input.rows) {
      if (count === captured.capacity) captured.grow(count + SLOT_VECTOR_CHUNK);
      captured.write(count, row);
      count += 1;
      yield "validating";
    }
  } catch (cause) {
    throw rowsReadError(cause);
  }
  const rows = captured.finish();
  const idBuilder = new SlotVectorBuilder<TRowId>(count);
  {
    // Include count for one-based IDs. Keep capacity + 31 within uint32
    // when createMembership rounds up to whole words.
    const maxDenseId = Math.min(count, 0xffff_ffff - 32);
    let dense: MembershipBitset | undefined;
    let other: TransientMap<TRowId, true> | undefined;
    for (let i = 0; i < count; i++) {
      const rowId = captureRowId(slotVectorGet(rows, i)!, input.getRowId);
      if (
        typeof rowId === "number" &&
        Number.isInteger(rowId) &&
        rowId >= 0 &&
        rowId <= maxDenseId
      ) {
        dense ??= createMembership(maxDenseId + 1);
        if (testMembershipBit(dense, rowId)) throw duplicateRowIdError(rowId);
        setMembershipBit(dense, rowId);
      } else {
        // Packing saves per-ID leaves on flat builds, but increased frame
        // gaps during grouped preparation in Chromium.
        other ??= (
          input.grouped
            ? createPersistentMap<TRowId, true>()
            : createPackedMap<TRowId, true>()
        ).asTransient();
        if (other.has(rowId)) throw duplicateRowIdError(rowId);
        other.set(rowId, true);
      }
      idBuilder.write(i, rowId);
      yield "validating";
    }
  }
  const ids = idBuilder.finish();

  const checks = new SlotVectorBuilder<RowIntegrityInspection<TRowId>>(count);
  for (let i = 0; i < count; i++) {
    checks.write(
      i,
      inspectRowIntegrity(
        slotVectorGet(rows, i)!,
        slotVectorGet(ids, i)!,
        undefined,
        false,
      ),
    );
    yield "validating";
  }
  const inspections = checks.finish();

  yield "evaluating";
  const draft = createRowStoreDraft(input);
  const recordsBySlot = new SlotVectorBuilder<
    RowRecord<TRow, TRowId, TColumns>
  >(count);
  for (let i = 0; i < count; i++) {
    const record = draft.append(
      slotVectorGet(rows, i)!,
      slotVectorGet(ids, i)!,
      i,
      slotVectorGet(inspections, i)!,
    );
    recordsBySlot.write(record.slot, record);
    yield "evaluating";
  }
  return {
    ...draft.finish(),
    recordsBySlot: recordsBySlot.finish(),
    // Same-reference mutation requires a previous revision.
    diagnostics: Object.freeze([]),
  };
}
