import {
  classifyQueryDelta,
  compareWithSortKeys,
  filterVerdict,
  sortKeysOf,
  type CompiledAggregateDependency,
  type CompiledQuery,
} from "./compiled-query";
import { lowerCalendarDateAggregate } from "./calendar-date-aggregates";
import type { PretableAggregator, PretableRowId } from "./column-types";
import type { LocalRowModelInstrumentation } from "./diagnostics";
import type { RevisionRoot, RowRecord } from "./internal-types";
import { slotVectorGet } from "./slot-vector";
import { rowPassesFilter } from "./filter-membership";
import {
  createAggregateTree,
  createScalarAggregateCell,
  instrumentAggregateTree,
  isScalarBuiltinAggregator,
  type AggregateTree,
  type AggregateTreeLeaf,
  type BuiltinAggregatorName,
} from "./persistent/aggregate-tree";
import type {
  PretableEngineSummary,
  PretableSummaryScope,
} from "./summary-types";

type Tree = AggregateTree<
  PretableRowId,
  object,
  unknown,
  CompiledAggregateDependency<unknown>,
  unknown
>;
type Leaf = AggregateTreeLeaf<
  PretableRowId,
  object,
  unknown,
  CompiledAggregateDependency<unknown>
>;
type Roots = ReadonlyMap<string, Tree>;
export interface SummaryIndex {
  readonly roots: Readonly<Partial<Record<PretableSummaryScope, Roots>>>;
  readonly results: Readonly<
    Partial<Record<PretableSummaryScope, PretableEngineSummary>>
  >;
}

type RuntimeAggregate =
  BuiltinAggregatorName | PretableAggregator<object, unknown, unknown, unknown>;
function emptyRoots<TColumns>(
  plan: CompiledQuery<TColumns>,
  instrumentation?: LocalRowModelInstrumentation,
): Roots {
  const roots = new Map<string, Tree>();
  for (const column of plan.derivations as readonly {
    readonly id: string;
    readonly type: string;
    readonly aggregate?: RuntimeAggregate;
  }[]) {
    if (column.aggregate === undefined) continue;
    const aggregate = lowerCalendarDateAggregate(
      column.type,
      column.aggregate,
    ) as RuntimeAggregate;
    const factory = createAggregateTree as unknown as (options: {
      columnId: string;
      aggregator: RuntimeAggregate;
      compare: (a: Leaf, b: Leaf) => number;
    }) => Tree;
    const tree = isScalarBuiltinAggregator(aggregate)
      ? createScalarAggregateCell<
          PretableRowId,
          object,
          unknown,
          CompiledAggregateDependency<unknown>
        >({ columnId: column.id, aggregator: aggregate })
      : factory({
          columnId: column.id,
          aggregator: aggregate,
          compare: (a, b) =>
            compareWithSortKeys(
              plan,
              {
                rowId: a.id,
                row: a.row,
                sourceOrder: a.dependency.sourceOrder,
              } as never,
              a.dependency.sortKeys as never,
              {
                rowId: b.id,
                row: b.row,
                sourceOrder: b.dependency.sourceOrder,
              } as never,
              b.dependency.sortKeys as never,
            ),
        });
    roots.set(column.id, instrumentAggregateTree(tree, instrumentation));
  }
  return roots;
}

function finish(roots: SummaryIndex["roots"]): SummaryIndex {
  const results: Partial<Record<PretableSummaryScope, PretableEngineSummary>> =
    {};
  for (const scope of ["all", "filtered"] as const) {
    const trees = roots[scope];
    if (trees === undefined) continue;
    const values: Record<string, unknown> = Object.create(null);
    for (const [id, tree] of trees) values[id] = tree.finalize();
    results[scope] = Object.freeze({ scope, values: Object.freeze(values) });
  }
  return Object.freeze({
    roots: Object.freeze(roots),
    results: Object.freeze(results),
  });
}

function contribute<TRow extends object, TId extends PretableRowId, TColumns>(
  roots: Roots,
  record: RowRecord<TRow, TId, TColumns>,
  orderingPlan: CompiledQuery<TColumns> | undefined,
  add: boolean,
  instrumentation?: LocalRowModelInstrumentation,
): Roots {
  if (instrumentation) instrumentation.work.summaryRowsVisited += 1;
  const next = new Map(roots);
  for (const entry of record.metadata.aggregateLeaves as readonly {
    columnId: string;
    allLeaf: Leaf;
  }[]) {
    const tree = next.get(entry.columnId);
    if (tree === undefined) continue;
    if (instrumentation) instrumentation.work.summaryCellsUpdated += 1;
    // Ordered trees remove by ID and scalar cells only need the original
    // value. A replacement cache may lack a retired record's sort keys.
    // Grouped identity inserts already carry the ordering dependencies.
    const leaf =
      !add || orderingPlan === undefined
        ? entry.allLeaf
        : {
            ...entry.allLeaf,
            dependency: {
              sourceOrder: record.sourceOrder,
              sortKeys: sortKeysOf(orderingPlan, record as never) as never,
            },
          };
    next.set(
      entry.columnId,
      add ? tree.insertOrReplace(leaf) : tree.remove(record.rowId, leaf),
    );
  }
  return next;
}

/** Only affected records are visited, scalar cells apply exact inverse deltas. */
export function updateSummaryIndex<
  TRow extends object,
  TId extends PretableRowId,
  TColumns,
>(
  previous: RevisionRoot<TRow, TId, TColumns>,
  next: RevisionRoot<TRow, TId, TColumns>,
  ids: readonly TId[],
  instrumentation?: LocalRowModelInstrumentation,
): SummaryIndex | undefined {
  if (previous.summaries === undefined) return undefined;
  const roots = { ...previous.summaries.roots };
  for (const scope of ["all", "filtered"] as const) {
    let trees = roots[scope];
    if (trees === undefined) continue;
    for (const id of ids) {
      const old = previous.rows.get(id);
      const current = next.rows.get(id);
      if (old && (scope === "all" || rowPassesFilter(previous, id)))
        trees = contribute(
          trees,
          old,
          previous.queryPlan,
          false,
          instrumentation,
        );
      if (current && (scope === "all" || rowPassesFilter(next, id)))
        trees = contribute(
          trees,
          current,
          next.queryPlan,
          true,
          instrumentation,
        );
    }
    roots[scope] = trees;
  }
  return finish(roots);
}

export function retainSummaryScopes(
  index: SummaryIndex | undefined,
  scopes: readonly PretableSummaryScope[],
): SummaryIndex | undefined {
  if (index === undefined || scopes.length === 0) return undefined;
  const roots: Partial<Record<PretableSummaryScope, Roots>> = {};
  const results: Partial<Record<PretableSummaryScope, PretableEngineSummary>> =
    {};
  for (const scope of scopes) {
    roots[scope] = index.roots[scope];
    results[scope] = index.results[scope];
  }
  return Object.freeze({
    roots: Object.freeze(roots),
    results: Object.freeze(results),
  });
}

// The compiler emits aggregate leaves in derivation order. Scalar cells read
// only the value, so neither the leaf nor its ordering dependency needs rebasing.
type ScalarDraft = ReturnType<Tree["asTransient"]>[];

function applyScalarRow(
  cells: ScalarDraft,
  leaves: readonly { readonly allLeaf: Leaf }[],
  add: boolean,
  instrumentation?: LocalRowModelInstrumentation,
) {
  if (instrumentation) {
    instrumentation.work.summaryRowsVisited += 1;
    instrumentation.work.summaryCellsUpdated += cells.length;
  }
  for (let i = 0; i < cells.length; i++) {
    const leaf = leaves[i].allLeaf;
    if (add) cells[i].insertOrReplace(leaf);
    else cells[i].remove(leaf.id, leaf);
  }
}

function createScalarSummaryBuild<
  TRow extends object,
  TId extends PretableRowId,
  TColumns,
>(
  source: RevisionRoot<TRow, TId, TColumns>,
  plan: CompiledQuery<TColumns>,
  scopes: readonly PretableSummaryScope[],
  instrumentation?: LocalRowModelInstrumentation,
  matchesSlot?: (slot: number) => boolean,
) {
  const unfiltered =
    !plan.quickFilterBinding && plan.query.filters.length === 0;
  const empty = emptyRoots(plan, instrumentation);
  const draft = () => Array.from(empty.values(), (tree) => tree.asTransient());
  const freeze = (cells: ScalarDraft): Roots =>
    new Map(plan.aggregateColumnIds.map((id, i) => [id, cells[i].freeze()]));
  let slot = 0;
  let all: ScalarDraft | undefined;
  let filtered: ScalarDraft | undefined;

  function restart() {
    slot = 0;
    // Transactions maintain all-input roots even while a query is pending.
    // On an unconstrained Clear both scopes can share those immutable cells.
    all =
      (scopes.includes("all") || unfiltered) && !source.summaries?.roots.all
        ? draft()
        : undefined;
    filtered = scopes.includes("filtered") && !unfiltered ? draft() : undefined;
  }
  restart();

  return {
    retainScopes(requested: readonly PretableSummaryScope[]) {
      scopes = scopes.filter((scope) => requested.includes(scope));
      if (!scopes.includes("all") && !unfiltered) all = undefined;
      if (!scopes.includes("filtered")) filtered = undefined;
    },
    append(target: RevisionRoot<TRow, TId, TColumns>, ids: readonly TId[]) {
      // Expansion and lease changes leave data intact. An interim root can
      // lack the all-input lease even when we still have its valid cells.
      if (!ids.length) return;
      source = target;
      // The candidate replays before the next summary step. A changed slot
      // may already belong to a different row. Restart the private cells from
      // the latest root instead of keeping a per-row undo log.
      restart();
    },
    step(): boolean {
      if ((!all && !filtered) || slot >= source.slotCapacity) return true;
      const record = slotVectorGet(source.recordsBySlot, slot++);
      if (!record) return false;
      const leaves = record.metadata.aggregateLeaves as readonly {
        allLeaf: Leaf;
      }[];
      if (all) applyScalarRow(all, leaves, true, instrumentation);
      // Acquisitions have committed membership. Transitions have either
      // candidate slot membership or the verdict cached by plan.evaluate.
      if (
        filtered &&
        (plan === source.queryPlan
          ? rowPassesFilter(source, record.rowId)
          : (matchesSlot?.(record.slot) ??
            filterVerdict(plan, record as never)))
      )
        applyScalarRow(filtered, leaves, true, instrumentation);
      return false;
    },
    finish() {
      const roots: Partial<Record<PretableSummaryScope, Roots>> = {};
      const total = all ? freeze(all) : source.summaries?.roots.all;
      if (scopes.includes("all")) roots.all = total;
      if (scopes.includes("filtered"))
        roots.filtered = unfiltered ? total : freeze(filtered!);
      return finish(roots);
    },
  };
}

/** A private rebuild: one source record or replay record per cooperative step. */
export function createSummaryBuild<
  TRow extends object,
  TId extends PretableRowId,
  TColumns,
>(
  captured: RevisionRoot<TRow, TId, TColumns>,
  plan: CompiledQuery<TColumns>,
  scopes: readonly PretableSummaryScope[],
  instrumentation: LocalRowModelInstrumentation | undefined,
  {
    matchesSlot,
    quickFilterEnabled,
    immutableBatchRows,
  }: {
    readonly matchesSlot?: (slot: number) => boolean;
    readonly quickFilterEnabled?: boolean;
    readonly immutableBatchRows?: boolean;
  },
) {
  const scalarOnly = (
    plan.derivations as readonly { aggregate?: unknown }[]
  ).every(
    ({ aggregate }) =>
      aggregate === undefined || isScalarBuiltinAggregator(aggregate),
  );
  if (
    (plan.quickFilterBinding ||
      captured.queryPlan.quickFilterBinding ||
      (quickFilterEnabled &&
        plan === captured.queryPlan &&
        plan.query.filters.length === 0)) &&
    (plan === captured.queryPlan ||
      classifyQueryDelta(captured.queryPlan, plan)?.derivationsChanged ===
        false) &&
    scalarOnly
  )
    return createScalarSummaryBuild(
      captured,
      plan,
      scopes,
      instrumentation,
      matchesSlot,
    );
  let activeScopes = [...scopes];
  const groupedIdentity = !!matchesSlot && plan.query.rowGroups.length > 0;
  const orderingPlan = groupedIdentity ? undefined : plan;
  let latest = captured;
  const roots: Partial<Record<PretableSummaryScope, Roots>> = {};
  // A scalar lease on immutable batch rows can seal each accumulator once.
  // Keep the normal per-ID replay queue so incoming host updates cannot
  // repeatedly restart acquisition. Ordered/custom aggregates retain their
  // persistent ordering keys and callback sequence.
  const transient =
    immutableBatchRows && scalarOnly && plan === captured.queryPlan;
  const drafts: Partial<Record<PretableSummaryScope, ScalarDraft>> = {};
  for (const scope of activeScopes) {
    const empty = emptyRoots(plan, instrumentation);
    if (transient)
      drafts[scope] = Array.from(empty.values(), (cell) => cell.asTransient());
    else roots[scope] = empty;
  }
  function apply(
    scope: PretableSummaryScope,
    row: RowRecord<TRow, TId, TColumns>,
    add: boolean,
  ) {
    const cells = drafts[scope];
    if (!cells) {
      roots[scope] = contribute(
        roots[scope]!,
        row,
        orderingPlan,
        add,
        instrumentation,
      );
      return;
    }
    const leaves = row.metadata.aggregateLeaves as readonly { allLeaf: Leaf }[];
    applyScalarRow(cells, leaves, add, instrumentation);
  }
  const records = new Map<
    TId,
    { record: RowRecord<TRow, TId, TColumns>; matches: boolean }
  >();
  let iterator:
    Iterator<readonly [TId, RowRecord<TRow, TId, TColumns>]> | undefined =
    captured.rows.entries();
  // Coalesce by identity and retain only the latest record, never revision roots.
  const deltas = new Map<TId, RowRecord<TRow, TId, TColumns> | undefined>();
  function replace(
    id: TId,
    original: RowRecord<TRow, TId, TColumns> | undefined,
  ) {
    const old = records.get(id);
    if (old)
      for (const scope of activeScopes)
        if (scope === "all" || old.matches) apply(scope, old.record, false);
    records.delete(id);
    if (!original) return;
    const record =
      plan === captured.queryPlan || matchesSlot
        ? original
        : {
            ...original,
            metadata: plan.evaluate({
              rowId: id,
              row: original.row as never,
              sourceOrder: original.sourceOrder,
              slot: original.slot,
            }) as unknown as RowRecord<TRow, TId, TColumns>["metadata"],
          };
    // A completed identity sweep already owns membership and sort keys. Reusing
    // both avoids a second pass through every user-supplied display reader.
    const matches =
      plan === captured.queryPlan && plan.quickFilterBinding
        ? rowPassesFilter(latest, id)
        : (matchesSlot?.(record.slot) ?? filterVerdict(plan, record as never));
    records.set(id, { record, matches });
    for (const scope of activeScopes)
      if (scope === "all" || matches) apply(scope, record, true);
  }
  return {
    retainScopes(requested: readonly PretableSummaryScope[]) {
      activeScopes = activeScopes.filter((scope) => requested.includes(scope));
      for (const scope of ["all", "filtered"] as const)
        if (!activeScopes.includes(scope)) {
          delete roots[scope];
          delete drafts[scope];
        }
    },
    append(target: RevisionRoot<TRow, TId, TColumns>, ids: readonly TId[]) {
      latest = target;
      for (const id of ids) deltas.set(id, target.rows.get(id));
    },
    step(): boolean {
      if (iterator) {
        const item = iterator.next();
        if (!item.done) {
          // Candidate membership and keys already describe the latest
          // revision. Only contribute the queued replacement for this ID.
          if (matchesSlot && deltas.has(item.value[0])) return false;
          replace(item.value[0], item.value[1]);
          return false;
        }
        iterator = undefined;
      }
      const delta = deltas.entries().next();
      if (!delta.done) {
        deltas.delete(delta.value[0]);
        replace(delta.value[0], delta.value[1]);
        return false;
      }
      return true;
    },
    finish() {
      for (const scope of activeScopes) {
        const cells = drafts[scope];
        if (cells)
          roots[scope] = new Map(
            plan.aggregateColumnIds.map((id, i) => [id, cells[i].freeze()]),
          );
      }
      return finish(roots);
    },
  };
}
