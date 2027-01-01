import {
  SLOT_VECTOR_CHUNK,
  slotVectorGet,
  type SlotVector,
} from "./slot-vector";
import type { PretableSummaryScope } from "./summary-types";
import type { PretableRowId } from "./column-types";
import {
  compareWithSortKeys,
  filterVerdict,
  hasLocalAuthority,
  type CompiledQuery,
} from "./compiled-query";
import { orderedRowEntry } from "./ordered-row-entry";
import {
  attachGroupIndex,
  createGroupIndex,
  createGroupIndexBuildDraft,
  createIncrementalGroupIndexBuilder,
  hasOnlyBuiltinAggregates,
  dataAt,
  dataRankAtRef,
  getGroupIndex,
  isExpanded,
  nearestVisible,
  parentGroup,
  rowPassesFilterInGroupIndex,
  type GroupNode,
  visibleCount,
  visibleDataCount,
  visibleIndexOf,
  visibleRange,
} from "./group-index";
import type {
  OrderedRowEntry,
  RevisionRoot,
  RowRecord,
  VisibleIndexRoot,
} from "./internal-types";
import {
  createMembership,
  EMPTY_MEMBERSHIP,
  setMembershipBit,
  testMembershipBit,
  type MembershipBitset,
} from "./membership-bitset";
import { createCandidateOrderStatisticTree } from "./persistent/order-statistic-tree";
import type { PersistentMap } from "./persistent/persistent-map";
import type {
  PretableGroupId,
  PretableRowModelSnapshot,
  PretableVisibleRowRef,
} from "./types";

export function createFlatVisibleIndex<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  records: readonly RowRecord<TRow, TRowId, TColumns>[],
  queryPlan: CompiledQuery<TColumns>,
): VisibleIndexRoot<TRow, TRowId, TColumns> {
  const draft = createFlatVisibleTree<TRow, TRowId, TColumns>(
    queryPlan,
  ).asTransient();
  for (const record of records) {
    // The verdict is COMPUTED here and stays local: the tree this loop fills
    // IS where the answer is recorded, so storing it on the record would only
    // duplicate what membership already says.
    if (filterVerdict(queryPlan, record as never)) {
      draft.insertOrReplace(orderedRowEntry(queryPlan, record));
    }
  }
  return Object.freeze({ rows: draft.freeze() });
}

export function createVisibleIndex<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  records: readonly RowRecord<TRow, TRowId, TColumns>[],
  queryPlan: CompiledQuery<TColumns>,
  aggregateFilteredRows: boolean,
  overrides: PersistentMap<PretableGroupId, boolean>,
  options?: { readonly initialBuild: boolean },
): VisibleIndexRoot<TRow, TRowId, TColumns> {
  if (queryPlan.query.rowGroups.length === 0) {
    return createFlatVisibleIndex(records, queryPlan);
  }
  const rows = createFlatVisibleTree<TRow, TRowId, TColumns>(queryPlan);
  if (options?.initialBuild && hasOnlyBuiltinAggregates(queryPlan)) {
    // Construction has no intermediate readers. Seal once instead of allocating
    // persistent trees and aggregate cells for every intermediate revision.
    const draft = createGroupIndexBuildDraft<TRow, TRowId, TColumns>({
      queryPlan,
      aggregateFilteredRows,
      overrides,
      operation: "set-rows",
      packedIds: true,
    });
    try {
      for (const record of records) draft.insert(record);
      draft.sealSynchronously();
      return attachGroupIndex(rows, draft.finish());
    } finally {
      draft.release();
    }
  }
  return attachGroupIndex(
    rows,
    createGroupIndex(records, queryPlan, aggregateFilteredRows, overrides),
  );
}

/**
 * A fresh allocator gives startup dense slots in source order, and initial
 * expansion has no retained overrides. Each resume indexes at most one row
 * or seals one group unit, including when a sibling set is very wide.
 */
export function* buildInitialVisibleIndexCooperatively<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  recordsBySlot: SlotVector<RowRecord<TRow, TRowId, TColumns>>,
  capacity: number,
  queryPlan: CompiledQuery<TColumns>,
  aggregateFilteredRows: boolean,
  overrides: PersistentMap<PretableGroupId, boolean>,
): Generator<
  "indexing" | "finalizing",
  {
    readonly visible: VisibleIndexRoot<TRow, TRowId, TColumns>;
    readonly visibleSlots: MembershipBitset;
  }
> {
  yield "indexing";
  const rows = createFlatVisibleTree<TRow, TRowId, TColumns>(queryPlan);
  if (queryPlan.query.rowGroups.length === 0) {
    const draft = rows.asTransient();
    const visibleSlots = createMembership(capacity);
    for (let slot = 0; slot < capacity; slot++) {
      const record = slotVectorGet(recordsBySlot, slot)!;
      if (filterVerdict(queryPlan, record as never)) {
        draft.insertOrReplace(orderedRowEntry(queryPlan, record));
        setMembershipBit(visibleSlots, slot);
      }
      yield "indexing";
    }
    yield "finalizing";
    return { visible: Object.freeze({ rows: draft.freeze() }), visibleSlots };
  }

  const draft = hasOnlyBuiltinAggregates(queryPlan)
    ? createGroupIndexBuildDraft<TRow, TRowId, TColumns>({
        queryPlan,
        aggregateFilteredRows,
        overrides,
        operation: "set-rows",
        packedIds: true,
      })
    : undefined;
  const builder =
    draft ??
    createIncrementalGroupIndexBuilder<TRow, TRowId, TColumns>(
      queryPlan,
      aggregateFilteredRows,
      overrides,
    );
  try {
    for (let slot = 0; slot < capacity; slot++) {
      builder.insert(slotVectorGet(recordsBySlot, slot)!);
      yield "indexing";
    }
    yield "finalizing";
    if (draft) {
      let sealed;
      do {
        sealed = draft.sealStep();
        yield "finalizing";
      } while (!sealed);
    }
    return {
      visible: attachGroupIndex(rows, builder.finish()),
      visibleSlots: EMPTY_MEMBERSHIP,
    };
  } finally {
    draft?.release();
  }
}

/**
 * Membership bitset of a FLAT visible tree: one pass, `entry.record.slot`.
 * `capacity` must be the owning root's self-described `slotCapacity` (or the
 * value that will become it), never the live allocator's.
 */
export function membershipFromFlatTree<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  rows: VisibleIndexRoot<TRow, TRowId, TColumns>["rows"],
  capacity: number,
): MembershipBitset {
  const bits = createMembership(capacity);
  // `range(0, size)` rather than `entries()`: a full walk, and the tree's
  // materialized non-generator walk is the cheaper way to make one — ~1ms
  // against ~30ms at 50,000 rows (see `iterateEntries`).
  for (const entry of rows.range(0, rows.size)) {
    setMembershipBit(bits, entry.record.slot);
  }
  return bits;
}

export function createFlatVisibleTree<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(queryPlan: CompiledQuery<TColumns>, packedIds = false) {
  return createCandidateOrderStatisticTree<
    TRowId,
    OrderedRowEntry<TRow, TRowId, TColumns>,
    number
  >(
    {
      getId: (entry) => entry.record.rowId,
      // Entries carry their resolved keys, so a comparison is property reads
      // only — no store gets on this slice-hot path (the measured grouped-gate
      // regression was per-comparison WeakMap resolution).
      compare: (left, right) =>
        compareWithSortKeys<TColumns, TRowId>(
          queryPlan,
          left.record as never,
          left.keys,
          right.record as never,
          right.keys,
        ),
      measure: {
        empty: 0,
        fromEntry: () => 1,
        combine: (left, right) => left + right,
      },
    },
    packedIds,
  );
}

function dataRef<TRowId extends PretableRowId>(
  rowId: TRowId,
): PretableVisibleRowRef<TRowId> {
  return Object.freeze({ kind: "data", rowId });
}

// A gesture can outlive a disclosure change. Comparing these opaque tokens
// does not retain either revision through the token.
const selectionTokens = new WeakMap<object, object>();
function selectionToken(key: object) {
  let token = selectionTokens.get(key);
  if (!token) selectionTokens.set(key, (token = Object.freeze({})));
  return token;
}

const membershipIdentities = new WeakMap<object, WeakMap<object, object>>();

function membershipIdentity(rows: object, plan: object) {
  let plans = membershipIdentities.get(rows);
  if (!plans) membershipIdentities.set(rows, (plans = new WeakMap()));
  let identity = plans.get(plan);
  if (!identity) plans.set(plan, (identity = Object.freeze({})));
  return identity;
}

/** Separate from the renderer's dense flat-only slot contract. */
function selectionIndex<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  root: RevisionRoot<TRow, TRowId, TColumns>,
  model: object,
  savedRevision: number,
): PretableRowModelSnapshot<TRow, TRowId, TColumns>["ɵgroupSelection"] {
  if (!hasLocalAuthority(root.queryPlan)) return undefined;
  const grouped = getGroupIndex(root.visible);
  const idAt = (slot: number) => slotVectorGet(root.recordsBySlot, slot)?.rowId;
  const matches = (slot: number) => {
    if (!grouped) return testMembershipBit(root.visibleSlots, slot);
    const id = idAt(slot);
    return id !== undefined && rowPassesFilterInGroupIndex(grouped, id);
  };
  const expanded = (groupId: PretableGroupId) =>
    !!grouped && isExpanded(grouped, groupId, root.expansion.default);
  const path = (id: PretableGroupId | undefined) => {
    const ids: PretableGroupId[] = [];
    while (id !== undefined) {
      ids.push(id);
      id = grouped?.groups.get(id)?.parentGroupId;
    }
    return ids;
  };
  const ancestors = (slot: number) => {
    const id = idAt(slot);
    return path(id !== undefined ? grouped?.rowParents.get(id) : undefined);
  };

  // The measured children tree omits zero-match branches. Walk only those
  // children and the filtered leaf trees, independent of disclosure state.
  function* visit(
    group: GroupNode<TRow, TRowId, TColumns>,
    enter?: (ids: readonly PretableGroupId[]) => void,
  ): IterableIterator<number> {
    if (group.leaves.size) {
      enter?.(path(group.groupId));
      for (const entry of group.leaves.entries()) yield entry.record.slot;
    } else {
      for (const child of group.children.entries()) yield* visit(child, enter);
    }
  }

  function* headings(
    groups: Iterable<GroupNode<TRow, TRowId, TColumns>>,
  ): IterableIterator<PretableGroupId> {
    for (const group of groups) {
      yield group.groupId;
      if (group.children.size && expanded(group.groupId))
        yield* headings(group.children.entries());
    }
  }

  return Object.freeze({
    identity: membershipIdentity(root.rows, root.queryPlan),
    model,
    savedRevision,
    revision: root.revision,
    joinedRevision: (id: TRowId) => root.sourceOrder.get(id)?.joinedRevision,
    capacity: root.slotCapacity,
    depth: grouped?.levelCount ?? 0,
    visibleTotal: grouped
      ? visibleDataCount(grouped, root.expansion.default)
      : root.visible.rows.size,
    visibleGroups: () => headings(grouped?.roots.entries() ?? []),
    slotOf: (id: TRowId) => root.rows.get(id)?.slot,
    idAt,
    recordAt: (slot: number) =>
      slotVectorGet(root.recordsBySlot, slot)?.publicRow,
    get queryIdentity() {
      return selectionToken(root.queryPlan);
    },
    chunkSize: SLOT_VECTOR_CHUNK,
    chunkIdentity(slot: number) {
      const chunk =
        root.recordsBySlot.chunks[Math.floor(slot / SLOT_VECTOR_CHUNK)];
      return chunk && selectionToken(chunk);
    },
    matches,
    ancestors,
    expanded,
    visible: (slot: number) =>
      matches(slot) && (!grouped || ancestors(slot).every(expanded)),
    total: (id?: PretableGroupId) =>
      id === undefined
        ? (grouped?.counts.data ?? root.visible.rows.size)
        : (grouped?.groups.get(id)?.filteredCount ?? 0),
    *matchingSlots(
      groupId?: PretableGroupId,
      enter?: (ids: readonly PretableGroupId[]) => void,
    ) {
      if (groupId !== undefined) {
        const group = grouped?.groups.get(groupId);
        if (group?.filteredCount) yield* visit(group, enter);
      } else if (grouped) {
        for (const group of grouped.roots.entries()) yield* visit(group, enter);
      } else {
        for (const entry of root.visible.rows.entries())
          yield entry.record.slot;
      }
    },
  });
}

/** Creates an immutable indexed facade that closes over exactly one root. */
export function createFlatSnapshot<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  root: RevisionRoot<TRow, TRowId, TColumns>,
  model: object = Object.freeze({}),
  savedRevision = 0,
): PretableRowModelSnapshot<TRow, TRowId, TColumns> {
  // Identity only, including filtered and collapsed rows. A range acknowledgement
  // must never need to enumerate the input or expose hidden row content.
  const ɵmatchesSourceRow = (id: TRowId, expected: TRow) =>
    root.rows.get(id)?.row === expected;
  const grouped = getGroupIndex(root.visible);
  const ɵgroupSelection = selectionIndex(root, model, savedRevision);
  if (grouped !== undefined) {
    const policy = root.expansion.default;
    const resolveCurrentRecord = (record: RowRecord<TRow, TRowId, TColumns>) =>
      root.rows.get(record.rowId) ?? record;
    const publicRowAt = (index: number) =>
      visibleRange(grouped, policy, index, index + 1, resolveCurrentRecord)[0];
    const refAtDataRank = (index: number) =>
      dataAt(grouped, policy, index, resolveCurrentRecord);
    const neighbor = (ref: PretableVisibleRowRef<TRowId>, delta: -1 | 1) => {
      const rank = dataRankAtRef(grouped, policy, ref);
      if (rank === undefined) return undefined;
      return dataAt(
        grouped,
        policy,
        ref.kind === "data" ? rank + delta : rank + (delta < 0 ? -1 : 0),
        resolveCurrentRecord,
      );
    };
    const count = visibleCount(grouped, policy);
    const dataCount = visibleDataCount(grouped, policy);
    return Object.freeze({
      getSummary: (scope: PretableSummaryScope) =>
        root.summaries?.results[scope],
      aggregateColumnIds: root.queryPlan.aggregateColumnIds,
      revision: root.revision,
      sourceRowCount: root.rows.size,
      visibleRowCount: count,
      visibleDataRowCount: dataCount,
      rowAt: publicRowAt,
      range: (start: number, end: number) =>
        visibleRange(grouped, policy, start, end, resolveCurrentRecord),
      indexOf: (ref: PretableVisibleRowRef<TRowId>) =>
        visibleIndexOf(grouped, policy, ref),
      dataIndexOf: (ref: PretableVisibleRowRef<TRowId>) =>
        dataRankAtRef(grouped, policy, ref) ?? -1,
      dataRowAt: refAtDataRank,
      firstDataRow: () => refAtDataRank(0),
      lastDataRow: () => refAtDataRank(dataCount - 1),
      nextDataRow: (ref: PretableVisibleRowRef<TRowId>) => neighbor(ref, 1),
      previousDataRow: (ref: PretableVisibleRowRef<TRowId>) =>
        neighbor(ref, -1),
      parentGroupOf: (ref: PretableVisibleRowRef<TRowId>) =>
        parentGroup(grouped, ref, policy),
      nearestVisibleRef: (ref: PretableVisibleRowRef<TRowId>) =>
        nearestVisible(grouped, ref, policy),
      isGroupExpanded: (groupId: PretableGroupId) =>
        isExpanded(grouped, groupId, policy),
      // Dense reads answer `undefined` wholesale on grouped roots: group rows
      // carry no slot, and the seam's contract is all-or-nothing — the caller
      // falls back to string identities.
      ɵgroupSelection,
      ɵmatchesSourceRow,
      ɵvisibleSlotRange: () => undefined,
      ɵslotOfRowId: () => undefined,
      ɵslotCapacity: () => undefined,
      query: root.queryPlan.query,
      expansion: root.expansion.state,
    });
  }
  const visible = root.visible.rows;
  const publicRowAt = (index: number) => {
    const ordered = visible.entryAt(index);
    return ordered === undefined
      ? undefined
      : root.rows.get(ordered.record.rowId)?.publicRow;
  };
  const lookupRank = (
    ref: PretableVisibleRowRef<TRowId>,
  ): number | undefined =>
    ref.kind === "data" ? visible.rankOf(ref.rowId) : undefined;
  return Object.freeze({
    getSummary: (scope: PretableSummaryScope) => root.summaries?.results[scope],
    aggregateColumnIds: root.queryPlan.aggregateColumnIds,
    revision: root.revision,
    sourceRowCount: root.rows.size,
    visibleRowCount: visible.size,
    visibleDataRowCount: visible.size,
    rowAt: publicRowAt,
    range: (start: number, end: number) =>
      Object.freeze(
        visible
          .range(start, end)
          .map((entry) => root.rows.get(entry.record.rowId)?.publicRow)
          .filter((row): row is NonNullable<typeof row> => row !== undefined),
      ),
    indexOf: (ref: PretableVisibleRowRef<TRowId>) => lookupRank(ref) ?? -1,
    dataIndexOf: (ref: PretableVisibleRowRef<TRowId>) => lookupRank(ref) ?? -1,
    dataRowAt: publicRowAt,
    firstDataRow: () => publicRowAt(0),
    lastDataRow: () => publicRowAt(visible.size - 1),
    nextDataRow: (ref: PretableVisibleRowRef<TRowId>) => {
      const rank = lookupRank(ref);
      return rank === undefined ? undefined : publicRowAt(rank + 1);
    },
    previousDataRow: (ref: PretableVisibleRowRef<TRowId>) => {
      const rank = lookupRank(ref);
      return rank === undefined ? undefined : publicRowAt(rank - 1);
    },
    parentGroupOf: () => undefined,
    nearestVisibleRef: (ref: PretableVisibleRowRef<TRowId>) => {
      if (ref.kind !== "data" || visible.rankOf(ref.rowId) === undefined)
        return undefined;
      return dataRef(ref.rowId);
    },
    isGroupExpanded: () => false,
    // The tree's materialized `range` walk, slots only: on a flat root every
    // entry is a data row, and a record's slot is carried across updates, so
    // `entry.record.slot` IS the current binding — no row-store resolution
    // per row (see `membershipFromFlatTree` for the same read).
    ɵgroupSelection,
    ɵmatchesSourceRow,
    ɵvisibleSlotRange: (start: number, end: number) =>
      Object.freeze(
        visible.range(start, end).map((entry) => entry.record.slot),
      ),
    ɵslotOfRowId: (rowId: TRowId) => root.rows.get(rowId)?.slot,
    ɵslotCapacity: () => root.slotCapacity,
    query: root.queryPlan.query,
    expansion: root.expansion.state,
  });
}
