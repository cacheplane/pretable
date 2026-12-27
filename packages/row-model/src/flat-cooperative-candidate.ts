import {
  adoptEvaluationCache,
  discardCandidateEvaluation,
  fillSortKeysFromPrevious,
  sortKeysIfPasses,
  filterVerdict,
  isFilterOnlyChange,
  type CompiledQuery,
  type CompiledSortKey,
} from "./compiled-query";
import type { PretableRowId } from "./column-types";
import type {
  OrderedRowEntry,
  RevisionRoot,
  RowRecord,
  VisibleIndexRoot,
} from "./internal-types";
import {
  createPersistentMap,
  instrumentPersistentMap,
} from "./persistent/persistent-map";
import type { TransientMap } from "./persistent/transient";
import {
  instrumentOrderStatisticTree,
  type TransientOrderStatisticTree,
} from "./persistent/order-statistic-tree";
import { SlotVectorBuilder } from "./slot-vector";
import { orderedRowEntry } from "./ordered-row-entry";
import { createFlatVisibleTree } from "./visible-index";
import {
  clearMembershipBit,
  cloneMembership,
  createMembership,
  setMembershipBit,
  testMembershipBit,
  type MembershipBitset,
} from "./membership-bitset";
import {
  registerCooperativeTransitionCandidateDiagnostics,
  type CooperativeTransitionCandidate,
  type CooperativeTransitionDelta,
  type CreateCooperativeTransitionCandidateOptions,
} from "./cooperative-transition";

/**
 * The flat (ungrouped) cooperative transition candidate. Builds against an
 * immutable source root and replays exact live-row deltas; nothing reachable
 * here is published before `finish` returns the swap root.
 *
 * A flat candidate has no group index, no bulk builder, no seal phase, and no
 * expansion-override reconciliation: it completes when the source sweep and
 * the delta queue drain.
 *
 * Two lanes (#490):
 *
 * - **Identity-carry** (flat `set-query` over a flat captured root): the
 *   captured root and every replay target already have the correct rows and
 *   slot vector. Carry both together and only rebuild visibility/membership.
 * - **Evaluate** (`set-derivations`, or a grouped captured root): metadata
 *   changes. Build fresh records into a transient map and final slot chunks
 *   as each source row or replay unit is processed.
 */
export function createFlatCooperativeCandidate<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  options: CreateCooperativeTransitionCandidateOptions<TRow, TRowId, TColumns>,
): CooperativeTransitionCandidate<TRow, TRowId, TColumns> {
  const operation = options.operation;
  const quickFilter = !!(
    options.queryPlan.quickFilterBinding ||
    options.captured.queryPlan.quickFilterBinding
  );
  // An all-input summary can be leased during the sweep or after commit.
  // Its aggregate leaves need current ordering keys even for excluded rows.
  const needsAllKeys =
    quickFilter && options.queryPlan.aggregateColumnIds.length > 0;
  const instrumentation = options.instrumentation;
  /**
   * Lane eligibility (spec amendment): identity-carry requires the CAPTURED
   * plan to be ungrouped too — a grouped→flat `set-query` captures records
   * whose metadata still holds the grouped `groupPath`/`aggregateLeaves`, so
   * those transitions re-evaluate. The NEXT plan is already known flat: the
   * shared constructor dispatches here only when
   * `queryPlan.query.rowGroups.length === 0`.
   */
  const identityCarry =
    options.operation === "set-query" &&
    options.captured.queryPlan.query.rowGroups.length === 0;
  /**
   * Whole-store evaluation-cache handoff, gated on the SAME precondition the
   * synchronous filter rebuild owns (`adoptEvaluationCache`'s documented
   * contract): only a filter-only change leaves every cached field —
   * including the sort-key arrays, which are index-aligned to the plan that
   * wrote them — valid under the next plan. On a sort-changed set-query the
   * per-row `fillSortKeysFromPrevious` below carries what it can instead.
   * Pure perf lever either way: nothing below depends on the adoption.
   */
  const adopted = isFilterOnlyChange(
    options.captured.queryPlan,
    options.queryPlan,
  );
  const adoptCache = (
    next: CompiledQuery<TColumns>,
    source: CompiledQuery<TColumns>,
  ) => {
    adoptEvaluationCache(next, source);
    if (instrumentation) instrumentation.work.evaluationCacheAdoptions += 1;
  };
  if (adopted) adoptCache(options.queryPlan, options.captured.queryPlan);
  let retained:
    | {
        sourcePlan: CompiledQuery<TColumns>;
        /** Captured at first, then advanced together after each replayed delta. */
        sourceRows: RevisionRoot<TRow, TRowId, TColumns>["rows"];
        sourceSlots: RevisionRoot<TRow, TRowId, TColumns>["recordsBySlot"];
        queryPlan: CompiledQuery<TColumns>;
        sourceOrder: RevisionRoot<TRow, TRowId, TColumns>["sourceOrder"];
        expansion: RevisionRoot<TRow, TRowId, TColumns>["expansion"];
        /**
         * BOTH lanes' visible tree, built TRANSIENT and frozen once at
         * `finish`: nothing outside the candidate can reach it mid-flight,
         * and the transient's byId writes are O(1) in-place instead of a
         * HAMT path copy per visible row — which is what keeps the lanes'
         * `hamtNodesCopied` pins honest rather than merely uncounted.
         * `null` only after `release`.
         */
        transientFlatRows: TransientOrderStatisticTree<
          TRowId,
          OrderedRowEntry<TRow, TRowId, TColumns>,
          number
        > | null;
        /** Only the evaluate lane produces fresh records. */
        recordsBySlot: SlotVectorBuilder<
          RowRecord<TRow, TRowId, TColumns>
        > | null;
        /**
         * The slot-space size for the root `finish` will publish. Seeded from
         * the CAPTURED root's self-described capacity and widened only by
         * replayed delta targets' capacities — never read from the live
         * allocator, so growth after capture cannot leak into this build's
         * domain.
         */
        slotCapacity: number;
        /**
         * BOTH lanes: the membership bitset the build sweep fills as it
         * verdicts each row (and replay maintains) — published verbatim at
         * `finish`, deleting the O(n) `membershipFromFlatTree` walk from the
         * finish stack in every lane of this module. Mutable here because
         * nothing is published mid-flight. `null` only after `release`.
         */
        membership: MembershipBitset | null;
        /**
         * Identity lane's build cursor: an ascending CHUNK walk over the
         * CAPTURED root's chunked slot vector. One whole slot-vector chunk
         * per `step()` (M2 amendment, #490; holes are skipped for free and
         * never counted); `null` once exhausted, mirroring `iterator`.
         */
        sweep: { chunkIndex: number; offset: number } | null;
        /** Evaluate lane only, frozen once after replay. */
        transientRows: TransientMap<
          TRowId,
          RowRecord<TRow, TRowId, TColumns>
        > | null;
        /** Evaluate lane's build cursor (source order, as before the split). */
        iterator: Iterator<
          Readonly<{ readonly rowId: TRowId; readonly sourceOrder: number }>
        > | null;
        deltas: Array<CooperativeTransitionDelta<
          TRow,
          TRowId,
          TColumns
        > | null>;
        reconciledExpansion:
          RevisionRoot<TRow, TRowId, TColumns>["expansion"] | undefined;
      }
    | undefined = {
    sourcePlan: options.captured.queryPlan,
    sourceRows: options.captured.rows,
    sourceSlots: options.captured.recordsBySlot,
    queryPlan: options.queryPlan,
    sourceOrder: options.captured.sourceOrder,
    expansion: options.captured.expansion,
    transientFlatRows: instrumentOrderStatisticTree(
      createFlatVisibleTree<TRow, TRowId, TColumns>(
        options.queryPlan,
        quickFilter,
      ),
      instrumentation,
    ).asTransient(),
    recordsBySlot: identityCarry
      ? null
      : new SlotVectorBuilder(options.captured.slotCapacity),
    slotCapacity: options.captured.slotCapacity,
    membership: createMembership(options.captured.slotCapacity),
    sweep: identityCarry ? { chunkIndex: 0, offset: 0 } : null,
    transientRows: identityCarry
      ? null
      : instrumentPersistentMap(
          createPersistentMap<TRowId, RowRecord<TRow, TRowId, TColumns>>(),
          instrumentation,
        ).asTransient(),
    iterator: identityCarry ? null : options.captured.sourceOrder.entries(),
    deltas: [],
    reconciledExpansion: undefined,
  };
  // Candidate methods retain only the nullable state binding below. Clear the
  // input container so it cannot independently keep the captured root alive.
  options = undefined as never;
  let deltaIndex = 0;
  let deltaRowIndex = 0;
  let deltaRowPhase: "remove" | "insert" = "remove";
  let completedRows = 0;
  let totalRows = retained.sourceRows.size;
  let released = false;

  const resetOverrideReconciliation = (
    state: Exclude<typeof retained, undefined>,
  ): void => {
    // A flat candidate never starts an override reconciliation pass, so the
    // grouped module's `totalRows -= reconciliation.remaining` shrink can
    // never apply here; the only effect this reset has on the flat path is
    // clearing the reconciled-expansion marker.
    state.reconciledExpansion = undefined;
  };

  /**
   * Identity-carry unit: the record carries WHOLE — metadata included —
   * because on an ungrouped `set-query` no metadata field can change:
   * `groupPath` is `[]` under both plans (both are flat — the lane predicate
   * above pins the captured side), and `aggregateLeaves` derive from
   * derivations, which `set-query` does not touch. Leaves DO embed sortKeys
   * in their `dependency`, and they have flat-path readers: the group index
   * consumes them wholesale (`group-index.ts`), and `transaction-draft.ts`
   * reads them on flat commits too — but only plan-stable fields (`columnId`
   * and the column definition's own `aggregate` object in its leaf compare,
   * and `rebaseSourceOrder` rewrites `dependency.sourceOrder` while carrying
   * the embedded sort keys along unchanged). So stale embedded sortKeys can
   * PROPAGATE through later flat transactions without ever being read as
   * sort authority; a future grouped-leaves reader must re-derive before
   * consuming a root produced here. Sort keys proper are the one
   * plan-scoped piece, resolved via the per-row carry fill exactly as
   * `sort-rebuild.ts` does.
   */
  const carryRecord = (
    record: RowRecord<TRow, TRowId, TColumns>,
    sourcePlan: CompiledQuery<TColumns>,
  ): void => {
    const state = retained;
    if (state === undefined) return;
    if (instrumentation !== undefined) {
      // `rowsEvaluated` deliberately NOT incremented: nothing is evaluated
      // on this lane — that zero is the dense claim `work.test.ts` pins.
      instrumentation.work.transitionRows += 1;
    }
    if (adopted && !needsAllKeys) {
      // Fused: the adopted cache answers verdict AND keys from ONE read —
      // `work.test.ts` pins the one-lookup-per-swept-row budget, and the
      // un-fused arm below stays pinned as the counter's control.
      const keys = sortKeysIfPasses(
        state.queryPlan,
        record as never,
        instrumentation,
      ) as readonly CompiledSortKey<TColumns>[] | undefined;
      if (keys !== undefined) {
        state.transientFlatRows!.insertOrReplace(
          Object.freeze({ record, keys }),
        );
        setMembershipBit(state.membership!, record.slot);
      }
      return;
    }
    const passes = filterVerdict(
      state.queryPlan,
      record as never,
      instrumentation,
    );
    if (!passes && !needsAllKeys) return;
    const keys = fillSortKeysFromPrevious(
      state.queryPlan,
      sourcePlan,
      record as never,
      instrumentation,
    ) as readonly CompiledSortKey<TColumns>[];
    if (passes) {
      state.transientFlatRows!.insertOrReplace(Object.freeze({ record, keys }));
      setMembershipBit(state.membership!, record.slot);
    }
  };

  const removeRecord = (record: RowRecord<TRow, TRowId, TColumns>): void => {
    const state = retained;
    if (state === undefined) return;
    if (!identityCarry) {
      state.transientRows!.delete(record.rowId);
      state.recordsBySlot!.write(record.slot, undefined);
    }
    clearMembershipBit(state.membership!, record.slot);
    state.transientFlatRows!.remove(record.rowId);
  };

  const insertRecord = (source: RowRecord<TRow, TRowId, TColumns>): void => {
    const state = retained;
    if (state === undefined) return;
    // Evaluate lane, build AND replay: metadata genuinely depends on the
    // next plan's derivations (or the captured root was grouped), so the
    // record is rebuilt — but into the transient containers, so the per-row
    // cost is the evaluation itself, not a HAMT path copy.
    if (instrumentation !== undefined) {
      instrumentation.work.transitionRows += 1;
      instrumentation.work.rowsEvaluated += 1;
    }
    const metadata = state.queryPlan.evaluate({
      rowId: source.rowId,
      row: source.row as never,
      sourceOrder: source.sourceOrder,
      slot: source.slot,
    }) as unknown as RowRecord<TRow, TRowId, TColumns>["metadata"];
    const record = Object.freeze({ ...source, metadata });
    state.transientRows!.set(record.rowId, record);
    state.recordsBySlot!.write(record.slot, record);
    // Computed here, used here: the flat tree this inserts into is where
    // the verdict is recorded, and the membership bit rides along.
    if (filterVerdict(state.queryPlan, record as never)) {
      state.transientFlatRows!.insertOrReplace(
        orderedRowEntry(state.queryPlan, record),
      );
      setMembershipBit(state.membership!, record.slot);
    }
  };

  const removeReplayRow = (rowId: TRowId): void => {
    const state = retained;
    if (state === undefined) return;
    const previous = identityCarry
      ? state.sourceRows.get(rowId)
      : state.transientRows!.get(rowId);
    if (previous !== undefined) removeRecord(previous);
  };

  const insertReplayRow = (
    target: RevisionRoot<TRow, TRowId, TColumns>,
    rowId: TRowId,
  ): void => {
    const state = retained;
    if (state === undefined) return;
    const next = target.rows.get(rowId);
    if (next === undefined) return;
    // A changed sort or derivation has a private cache. In-place edits keep
    // the same WeakMap key, even if the replayed row now fails the filter.
    if (!adopted && target.queryPlan !== state.sourcePlan)
      discardCandidateEvaluation(state.queryPlan, next.row);
    if (identityCarry) carryRecord(next, target.queryPlan);
    else insertRecord(next);
  };

  /**
   * Identity lane's build unit: the next ALLOCATED slot-vector chunk, whole
   * (M2 amendment, #490). Under #518's slice runner the budget clock is
   * consulted after the first completed unit and then once per 32-unit
   * stride, so a ~1ms chunk unit means slices carry one or two chunks and
   * the 50k sweep pays ~50 scheduler hops instead of ~196 — the per-row
   * unit's slice overhead was the remaining fit-estimate gap, and
   * `maxUnitsPerSlice` becomes a non-binding backstop for this lane.
   *
   * `completedRows` stays ROW-denominated per the status contract: it
   * advances by the POPULATED slots processed, so holes skip for free and
   * the terminal accounting (`completedRows === totalRows` at settle) stays
   * exact. An absent chunk is all holes — zero rows — so it is skipped
   * without spending the unit; a present chunk bounds the unit's work at
   * one `SLOT_VECTOR_CHUNK` scan regardless of how many slots survive.
   */
  const sweepChunk = (state: Exclude<typeof retained, undefined>): boolean => {
    const cursor = state.sweep;
    if (cursor === null) return false;
    const chunks = state.sourceSlots.chunks;
    while (cursor.chunkIndex < chunks.length) {
      const chunk = chunks[cursor.chunkIndex];
      if (chunk === undefined) {
        cursor.chunkIndex += 1;
        continue;
      }
      // Formatting is host code. Yield between records on text transitions
      // instead of admitting a whole chunk before consulting the budget.
      while (cursor.offset < chunk.length) {
        const record = chunk[cursor.offset++];
        if (record !== undefined) {
          carryRecord(record, state.sourcePlan);
          completedRows += 1;
          if (quickFilter) return true;
        }
      }
      cursor.offset = 0;
      cursor.chunkIndex += 1;
      return true;
    }
    state.sweep = null;
    return false;
  };

  const candidate: CooperativeTransitionCandidate<TRow, TRowId, TColumns> = {
    matchesSlot:
      quickFilter && identityCarry
        ? (slot) => testMembershipBit(retained!.membership!, slot)
        : undefined,
    get completedRows() {
      return completedRows;
    },
    get totalRows() {
      return totalRows;
    },
    append(delta) {
      const state = retained;
      if (state === undefined) return;
      resetOverrideReconciliation(state);
      state.deltas.push(delta);
      // Capacity is monotone across commits, so the widest replayed target
      // bounds every slot this candidate can ever bind (still a captured
      // root's value — the live allocator is never consulted).
      state.slotCapacity = Math.max(
        state.slotCapacity,
        delta.target.slotCapacity,
      );
      state.recordsBySlot?.grow(state.slotCapacity);
      // Bitset capacity decision: the bitset is maintained incrementally, so
      // widening reallocates it here — a whole copy into the wider word
      // array. Provably correct because slots are stable (a bit's index
      // never changes) and setting a bit beyond a Uint32Array's length is a
      // silent no-op, so the copy MUST precede any replayed write to a
      // grown slot; `append` runs before every such write.
      // `membership` is non-null on every live candidate (both lanes arm it
      // at construction; only `release` nulls it, and the `retained` guard
      // above covers that).
      if ((state.slotCapacity + 31) >>> 5 > state.membership!.length) {
        state.membership = cloneMembership(
          state.membership!,
          state.slotCapacity,
        );
      }
      totalRows += delta.affectedRowIds.length * 2 + 1;
    },
    step() {
      const state = retained;
      if (state === undefined) return true;
      if (identityCarry) {
        if (sweepChunk(state)) return false;
      } else if (state.iterator !== null) {
        const source = state.iterator.next();
        if (!source.done) {
          const previous = state.sourceRows.get(source.value.rowId);
          if (previous !== undefined) insertRecord(previous);
          completedRows += 1;
          return false;
        }
        state.iterator = null;
      }

      while (deltaIndex < state.deltas.length) {
        const delta = state.deltas[deltaIndex];
        if (delta === null) {
          deltaIndex += 1;
          deltaRowIndex = 0;
          deltaRowPhase = "remove";
          continue;
        }
        // setRows recompiles the live plan on an in-place mutation. Adopt
        // its fresh keys before the first replayed insertion, while removals
        // still read the previous revision's slot owners.
        if (
          adopted &&
          delta.target.queryPlan !== state.sourcePlan &&
          deltaRowIndex === 0 &&
          deltaRowPhase === "remove"
        ) {
          if (!isFilterOnlyChange(delta.target.queryPlan, state.queryPlan))
            throw new Error("Incompatible flat filter replay.");
          adoptCache(state.queryPlan, delta.target.queryPlan);
        }
        const rowId = delta.affectedRowIds[deltaRowIndex];
        if (rowId !== undefined) {
          if (deltaRowPhase === "remove") {
            removeReplayRow(rowId);
            deltaRowPhase = "insert";
          } else {
            insertReplayRow(delta.target, rowId);
            deltaRowPhase = "remove";
            deltaRowIndex += 1;
          }
          completedRows += 1;
          return false;
        }
        // Removals above need the PREVIOUS slot owner. Advance both source
        // indexes only once all affected IDs have been replayed, so a later
        // delta can safely reuse slots released by this one.
        state.sourcePlan = delta.target.queryPlan;
        state.sourceRows = delta.target.rows;
        state.sourceSlots = delta.target.recordsBySlot;
        state.sourceOrder = delta.target.sourceOrder;
        state.expansion = delta.target.expansion;
        resetOverrideReconciliation(state);
        state.deltas[deltaIndex] = null;
        deltaIndex += 1;
        deltaRowIndex = 0;
        deltaRowPhase = "remove";
        completedRows += 1;
        return false;
      }
      // Terminal condition: the flat candidate is complete once the source
      // sweep and the delta queue drain. This mirrors the grouped module's
      // `reconcileOneOverride` short-circuit for a groupless state byte for
      // byte — it marks the expansion reconciled and reports completion in
      // the same step, without counting a unit against `completedRows`.
      state.reconciledExpansion = state.expansion;
      return true;
    },
    finish(revision) {
      const state = retained;
      if (state === undefined)
        throw new Error("Released transition candidate.");
      const visible: VisibleIndexRoot<TRow, TRowId, TColumns> = Object.freeze({
        rows: state.transientFlatRows!.freeze(),
      });
      return Object.freeze({
        revision,
        parentRevision: revision - 1,
        rows: state.transientRows?.freeze() ?? state.sourceRows,
        sourceOrder: state.sourceOrder,
        recordsBySlot: state.recordsBySlot?.finish() ?? state.sourceSlots,
        slotCapacity: state.slotCapacity,
        visibleSlots: state.membership!,
        visible,
        queryPlan: state.queryPlan,
        expansion: state.expansion,
        cause: Object.freeze({ kind: operation }),
      });
    },
    release() {
      const state = retained;
      if (state === undefined) return;
      released = true;
      state.iterator = null;
      state.sweep = null;
      state.transientRows = null;
      state.transientFlatRows = null;
      state.membership = null;
      state.recordsBySlot = null;
      state.reconciledExpansion = undefined;
      retained = undefined;
    },
  };
  registerCooperativeTransitionCandidateDiagnostics(candidate, () =>
    Object.freeze({
      released,
      hasCapturedRoot: retained !== undefined,
      hasQueryPlan: retained !== undefined,
      hasIterator:
        retained !== undefined &&
        (identityCarry ? retained.sweep !== null : retained.iterator !== null),
      deltaCount:
        retained?.deltas.reduce(
          (count, delta) => count + (delta === null ? 0 : 1),
          0,
        ) ?? 0,
      hasRows: retained !== undefined,
      hasSourceOrder: retained !== undefined,
      hasExpansion: retained !== undefined,
      hasFlatRows: retained !== undefined,
      // The flat lane never holds a group index or a bulk builder; the shape
      // matches the grouped module's registration with the grouped-only
      // fields pinned to their groupless values.
      hasGroups: false,
      deltaSlotCount: retained?.deltas.length ?? 0,
      processedDeltaCount: retained === undefined ? 0 : deltaIndex,
      retainedDeltaRootCount:
        retained?.deltas.reduce(
          (count, delta) => count + (delta === null ? 0 : 1),
          0,
        ) ?? 0,
      overrideReconciliationRemaining: 0,
    }),
  );
  return candidate;
}
