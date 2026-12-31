import {
  compareWithSortKeys,
  filterVerdict,
  type CompiledGroupKey,
  type CompiledQuery,
} from "./compiled-query";
import type { PretableRowId } from "./column-types";
import type { LocalRowModelInstrumentation } from "./diagnostics";
import {
  PretableInvalidGroupKeyError,
  PretableRowModelError,
  type PretableRowModelOperation,
} from "./errors";
import type {
  OrderedRowEntry,
  RowRecord,
  VisibleIndexRoot,
} from "./internal-types";
import { orderedRowEntry } from "./ordered-row-entry";
import {
  createAggregateTree,
  createDeferredMeasureTransientAggregateTree,
  createScalarAggregateCell,
  createTransientScalarAggregateCell,
  instrumentAggregateTree,
  isScalarBuiltinAggregator,
  type AggregateTree,
  type AggregateTreeLeaf,
  type BuiltinAggregatorName,
  type DeferredMeasureTransientAggregateTree,
} from "./persistent/aggregate-tree";
import type { PretableAggregator } from "./column-types";
import {
  createCandidateOrderStatisticTree,
  foldInsertedOrderStatisticTree,
  instrumentOrderStatisticTree,
  type OrderStatisticTree,
  type TransientOrderStatisticTree,
} from "./persistent/order-statistic-tree";
import { createPackedMap } from "./persistent/packed-map";
import {
  createPersistentMap,
  instrumentPersistentMap,
  type PersistentMap,
} from "./persistent/persistent-map";
import type { TransientMap } from "./persistent/transient";
import type {
  PretableDataRow,
  PretableExpansionDefault,
  PretableGroupId,
  PretableGroupRow,
  PretableVisibleRow,
  PretableVisibleRowRef,
} from "./types";

type AnyAggregateTree = AggregateTree<
  PretableRowId,
  object,
  unknown,
  unknown,
  unknown
>;

interface AggregateRoots {
  readonly all: ReadonlyMap<string, AnyAggregateTree>;
  readonly filtered: ReadonlyMap<string, AnyAggregateTree>;
}

interface PolicyCounts {
  readonly collapsed: number;
  readonly expanded: number;
  readonly throughDepth: readonly number[];
  /** Total post-filter descendants, independent of expansion. */
  readonly data: number;
  readonly dataCollapsed: number;
  readonly dataExpanded: number;
  readonly dataThroughDepth: readonly number[];
}

interface MeasuredGroupTree<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
> {
  readonly size: number;
  readonly measure: PolicyCounts;
  get(groupId: PretableGroupId): GroupNode<TRow, TRowId, TColumns> | undefined;
  insertOrReplace(
    entry: GroupNode<TRow, TRowId, TColumns>,
  ): MeasuredGroupTree<TRow, TRowId, TColumns>;
  /** Replace a resident group with identical ordering keys and visibility counts. */
  replaceAggregates(
    entry: GroupNode<TRow, TRowId, TColumns>,
  ): MeasuredGroupTree<TRow, TRowId, TColumns>;
  remove(groupId: PretableGroupId): MeasuredGroupTree<TRow, TRowId, TColumns>;
  entries(): IterableIterator<GroupNode<TRow, TRowId, TColumns>>;
  select(
    index: number,
    policy: PretableExpansionDefault,
  ):
    | {
        readonly entry: GroupNode<TRow, TRowId, TColumns>;
        readonly offset: number;
      }
    | undefined;
  measureBefore(
    groupId: PretableGroupId,
    policy: PretableExpansionDefault,
  ): number | undefined;
  selectData(
    index: number,
    policy: PretableExpansionDefault,
  ):
    | {
        readonly entry: GroupNode<TRow, TRowId, TColumns>;
        readonly offset: number;
      }
    | undefined;
  dataBefore(
    groupId: PretableGroupId,
    policy: PretableExpansionDefault,
  ): number | undefined;
  visitRange(
    start: number,
    end: number,
    policy: PretableExpansionDefault,
    visitor: (
      entry: GroupNode<TRow, TRowId, TColumns>,
      start: number,
      end: number,
    ) => void,
    diagnostics: MutableVisibleRangeDiagnostics,
  ): void;
}

interface MutableVisibleRangeDiagnostics {
  measuredNodeVisits: number;
}

export interface VisibleRangeDiagnostics {
  readonly measuredNodeVisits: number;
}

const visibleRangeDiagnostics = new WeakMap<object, VisibleRangeDiagnostics>();

export function getVisibleRangeDiagnosticsForTesting(
  range: readonly unknown[],
): VisibleRangeDiagnostics {
  const diagnostics = visibleRangeDiagnostics.get(range);
  if (diagnostics === undefined) {
    throw new TypeError("Diagnostics require a grouped visible range.");
  }
  return diagnostics;
}

const EMPTY_COUNTS: PolicyCounts = Object.freeze({
  collapsed: 0,
  expanded: 0,
  throughDepth: Object.freeze([]),
  data: 0,
  dataCollapsed: 0,
  dataExpanded: 0,
  dataThroughDepth: Object.freeze([]),
});

export interface GroupNode<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
> {
  readonly groupId: PretableGroupId;
  readonly path: readonly CompiledGroupKey<TColumns>[];
  readonly pathKeys: readonly string[];
  readonly depth: number;
  readonly columnId: string;
  readonly value: unknown;
  readonly key: string;
  readonly parentGroupId: PretableGroupId | undefined;
  readonly override: boolean | undefined;
  readonly childrenByKey: PersistentMap<
    string,
    GroupNode<TRow, TRowId, TColumns>
  >;
  readonly children: MeasuredGroupTree<TRow, TRowId, TColumns>;
  readonly leaves: OrderStatisticTree<
    TRowId,
    OrderedRowEntry<TRow, TRowId, TColumns>,
    number
  >;
  readonly filteredCount: number;
  readonly allCount: number;
  readonly aggregateRoots: AggregateRoots;
  readonly aggregates: Readonly<Record<string, unknown>>;
  readonly publicCollapsed: PretableGroupRow<TColumns>;
  readonly publicExpanded: PretableGroupRow<TColumns>;
  readonly counts: PolicyCounts;
}

export interface GroupIndexRoot<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
> {
  readonly levelCount: number;
  readonly queryPlan: CompiledQuery<TColumns>;
  readonly aggregateFilteredRows: boolean;
  readonly rootsByKey: PersistentMap<string, GroupNode<TRow, TRowId, TColumns>>;
  readonly roots: MeasuredGroupTree<TRow, TRowId, TColumns>;
  readonly groups: PersistentMap<
    PretableGroupId,
    GroupNode<TRow, TRowId, TColumns>
  >;
  readonly rowParents: PersistentMap<TRowId, PretableGroupId>;
  readonly counts: PolicyCounts;
}

const groupIndexInstrumentation = new WeakMap<
  object,
  LocalRowModelInstrumentation
>();

const groupedIndex = Symbol("pretable.grouped-index");

export type GroupedVisibleIndexRoot<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
> = VisibleIndexRoot<TRow, TRowId, TColumns> & {
  readonly [groupedIndex]: GroupIndexRoot<TRow, TRowId, TColumns>;
};

/**
 * The grouped half of the filter-verdict seam (see `./filter-membership`,
 * which owns the seam's documentation and re-exports this). It lives here
 * because it reads this module's internal invariant: EVERY inserted row gets
 * a `rowParents` entry, but only a PASSING row is inserted into its leaf
 * group's `leaves` tree — so leaf membership is the stored verdict, and a row
 * this index never saw is simply not a member.
 */
export function rowPassesFilterInGroupIndex<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(grouped: GroupIndexRoot<TRow, TRowId, TColumns>, rowId: TRowId): boolean {
  const parentGroupId = grouped.rowParents.get(rowId);
  if (parentGroupId === undefined) return false;
  return grouped.groups.get(parentGroupId)?.leaves.get(rowId) !== undefined;
}

export function getGroupIndex<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  visible: VisibleIndexRoot<TRow, TRowId, TColumns>,
): GroupIndexRoot<TRow, TRowId, TColumns> | undefined {
  return (visible as Partial<GroupedVisibleIndexRoot<TRow, TRowId, TColumns>>)[
    groupedIndex
  ];
}

export function attachGroupIndex<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  rows: VisibleIndexRoot<TRow, TRowId, TColumns>["rows"],
  groups: GroupIndexRoot<TRow, TRowId, TColumns>,
): GroupedVisibleIndexRoot<TRow, TRowId, TColumns> {
  return Object.freeze({ rows, [groupedIndex]: groups });
}

function escape(raw: string): string {
  return raw.replace(/%/g, "%25").replace(/\//g, "%2F").replace(/=/g, "%3D");
}

interface GroupKeyErrorContext {
  readonly operation: PretableRowModelOperation;
  readonly rowId?: PretableRowId;
  readonly columnId: string;
}

/** Canonical equality/identity key. Null and undefined intentionally share the legacy blank group. */
export function encodeGroupValue(
  value: unknown,
  context?: GroupKeyErrorContext,
): string {
  if (value === null || value === undefined) return "~";
  if (typeof value === "string") return `s:${value}`;
  if (typeof value === "number") {
    if (Number.isNaN(value)) return "n:NaN";
    if (Object.is(value, -0)) return "n:-0";
    return `n:${String(value)}`;
  }
  if (typeof value === "boolean") return `b:${String(value)}`;
  if (typeof value === "bigint") return `i:${String(value)}`;
  throw new PretableInvalidGroupKeyError(
    context?.operation ?? "set-query",
    context?.rowId,
    context?.columnId ?? "<unknown>",
    value,
  );
}

export function makeGroupId<TColumns>(
  path: readonly CompiledGroupKey<TColumns>[],
): PretableGroupId {
  return `__group__:${path
    .map(
      (entry) =>
        `${escape(entry.columnId)}=${escape(encodeGroupValue(entry.value))}`,
    )
    .join("/")}` as PretableGroupId;
}

function combineCounts(
  left: PolicyCounts,
  own: PolicyCounts,
  right: PolicyCounts,
): PolicyCounts {
  if (left === EMPTY_COUNTS && right === EMPTY_COUNTS) return own;
  // All siblings have one count per query level. Only empty subtrees omit them.
  const length = own.throughDepth.length;
  const throughDepth = new Array<number>(length);
  const dataThroughDepth = new Array<number>(length);
  for (let i = 0; i < length; i++) {
    throughDepth[i] =
      (left.throughDepth[i] ?? 0) +
      own.throughDepth[i]! +
      (right.throughDepth[i] ?? 0);
    dataThroughDepth[i] =
      (left.dataThroughDepth[i] ?? 0) +
      own.dataThroughDepth[i]! +
      (right.dataThroughDepth[i] ?? 0);
  }
  return Object.freeze({
    collapsed: left.collapsed + own.collapsed + right.collapsed,
    expanded: left.expanded + own.expanded + right.expanded,
    throughDepth: Object.freeze(throughDepth),
    data: left.data + own.data + right.data,
    dataCollapsed: left.dataCollapsed + own.dataCollapsed + right.dataCollapsed,
    dataExpanded: left.dataExpanded + own.dataExpanded + right.dataExpanded,
    dataThroughDepth: Object.freeze(dataThroughDepth),
  });
}

function groupCounts(
  depth: number,
  levelCount: number,
  override: boolean | undefined,
  descendants: PolicyCounts,
): PolicyCounts {
  const count = (expanded: boolean, descendant: number) =>
    (override ?? expanded) ? 1 + descendant : 1;
  return Object.freeze({
    collapsed: count(false, descendants.collapsed),
    expanded: count(true, descendants.expanded),
    throughDepth: Object.freeze(
      Array.from({ length: levelCount }, (_, policyDepth) =>
        count(depth <= policyDepth, descendants.throughDepth[policyDepth] ?? 0),
      ),
    ),
    data: descendants.data,
    dataCollapsed: (override ?? false) ? descendants.dataCollapsed : 0,
    dataExpanded: (override ?? true) ? descendants.dataExpanded : 0,
    dataThroughDepth: Object.freeze(
      Array.from({ length: levelCount }, (_, policyDepth) =>
        (override ?? depth <= policyDepth)
          ? (descendants.dataThroughDepth[policyDepth] ?? 0)
          : 0,
      ),
    ),
  });
}

function dataCountForPolicy(
  counts: PolicyCounts,
  policy: PretableExpansionDefault,
): number {
  if (policy.kind === "expanded") return counts.dataExpanded;
  if (policy.kind === "collapsed") return counts.dataCollapsed;
  if (policy.depth < 0) return counts.dataCollapsed;
  return (
    counts.dataThroughDepth[
      Math.min(policy.depth, counts.dataThroughDepth.length - 1)
    ] ?? counts.dataExpanded
  );
}

function countForPolicy(
  counts: PolicyCounts,
  policy: PretableExpansionDefault,
): number {
  if (policy.kind === "expanded") return counts.expanded;
  if (policy.kind === "collapsed") return counts.collapsed;
  if (policy.depth < 0) return counts.collapsed;
  return (
    counts.throughDepth[
      Math.min(policy.depth, counts.throughDepth.length - 1)
    ] ?? counts.expanded
  );
}

interface MeasuredNode<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
> {
  readonly entry: GroupNode<TRow, TRowId, TColumns>;
  readonly left: MeasuredNode<TRow, TRowId, TColumns> | null;
  readonly right: MeasuredNode<TRow, TRowId, TColumns> | null;
  readonly height: number;
  readonly size: number;
  readonly measure: PolicyCounts;
}

function measuredHeight(node: { readonly height: number } | null): number {
  return node?.height ?? 0;
}

function measuredNode<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  entry: GroupNode<TRow, TRowId, TColumns>,
  left: MeasuredNode<TRow, TRowId, TColumns> | null,
  right: MeasuredNode<TRow, TRowId, TColumns> | null,
  instrumentation?: LocalRowModelInstrumentation,
): MeasuredNode<TRow, TRowId, TColumns> {
  if (instrumentation !== undefined) instrumentation.work.groupNodesCopied += 1;
  return Object.freeze({
    entry,
    left,
    right,
    height: 1 + Math.max(measuredHeight(left), measuredHeight(right)),
    size: (left?.size ?? 0) + 1 + (right?.size ?? 0),
    measure: combineCounts(
      left?.measure ?? EMPTY_COUNTS,
      entry.counts,
      right?.measure ?? EMPTY_COUNTS,
    ),
  });
}

function measuredBalance<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  node: MeasuredNode<TRow, TRowId, TColumns>,
  instrumentation?: LocalRowModelInstrumentation,
): MeasuredNode<TRow, TRowId, TColumns> {
  const factor = measuredHeight(node.left) - measuredHeight(node.right);
  if (factor > 1) {
    let left = node.left!;
    if (measuredHeight(left.left) < measuredHeight(left.right)) {
      const pivot = left.right!;
      left = measuredNode(
        pivot.entry,
        measuredNode(left.entry, left.left, pivot.left, instrumentation),
        pivot.right,
        instrumentation,
      );
    }
    return measuredNode(
      left.entry,
      left.left,
      measuredNode(node.entry, left.right, node.right, instrumentation),
      instrumentation,
    );
  }
  if (factor < -1) {
    let right = node.right!;
    if (measuredHeight(right.right) < measuredHeight(right.left)) {
      const pivot = right.left!;
      right = measuredNode(
        pivot.entry,
        pivot.left,
        measuredNode(right.entry, pivot.right, right.right, instrumentation),
        instrumentation,
      );
    }
    return measuredNode(
      right.entry,
      measuredNode(node.entry, node.left, right.left, instrumentation),
      right.right,
      instrumentation,
    );
  }
  return node;
}

function compareGroupIds(
  left: PretableGroupId,
  right: PretableGroupId,
): number {
  return left === right ? 0 : left < right ? -1 : 1;
}

class PersistentMeasuredGroupTree<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
> implements MeasuredGroupTree<TRow, TRowId, TColumns> {
  readonly #root: MeasuredNode<TRow, TRowId, TColumns> | null;
  readonly #byId: PersistentMap<
    PretableGroupId,
    GroupNode<TRow, TRowId, TColumns>
  >;
  readonly #compare: (
    left: GroupNode<TRow, TRowId, TColumns>,
    right: GroupNode<TRow, TRowId, TColumns>,
  ) => number;
  readonly #instrumentation: LocalRowModelInstrumentation | undefined;

  constructor(
    root: MeasuredNode<TRow, TRowId, TColumns> | null,
    byId: PersistentMap<PretableGroupId, GroupNode<TRow, TRowId, TColumns>>,
    compare: (
      left: GroupNode<TRow, TRowId, TColumns>,
      right: GroupNode<TRow, TRowId, TColumns>,
    ) => number,
    instrumentation?: LocalRowModelInstrumentation,
  ) {
    this.#root = root;
    this.#byId = byId;
    this.#compare = compare;
    this.#instrumentation = instrumentation;
  }

  get size(): number {
    return this.#root?.size ?? 0;
  }
  get measure(): PolicyCounts {
    return this.#root?.measure ?? EMPTY_COUNTS;
  }
  withInstrumentation(
    instrumentation: LocalRowModelInstrumentation | undefined,
  ): MeasuredGroupTree<TRow, TRowId, TColumns> {
    if (instrumentation === this.#instrumentation) return this;
    return new PersistentMeasuredGroupTree(
      this.#root,
      instrumentPersistentMap(this.#byId, instrumentation),
      this.#compare,
      instrumentation,
    );
  }
  get(groupId: PretableGroupId) {
    return this.#byId.get(groupId);
  }

  #compareEntries(
    left: GroupNode<TRow, TRowId, TColumns>,
    right: GroupNode<TRow, TRowId, TColumns>,
  ): number {
    const result = this.#compare(left, right);
    return result < 0
      ? -1
      : result > 0
        ? 1
        : compareGroupIds(left.groupId, right.groupId);
  }

  // Cooperative sealing receives unique siblings, one per turn. A single
  // private root and ID draft avoid registering an intermediate tree's
  // private fields in the ES2018 WeakMaps for every edge.
  startSiblingBuild() {
    if (this.#root !== null) throw new Error("Expected an empty group tree.");
    let root: MeasuredNode<TRow, TRowId, TColumns> | null = null;
    const byId = this.#byId.asTransient();
    return {
      insert: (entry: GroupNode<TRow, TRowId, TColumns>) => {
        root = this.#insert(root, entry);
        byId.set(entry.groupId, entry);
      },
      finish: () =>
        new PersistentMeasuredGroupTree(
          root,
          byId.freeze(),
          this.#compare,
          this.#instrumentation,
        ),
    };
  }

  /** Initial construction only. Entries are unique and owned by the draft. */
  bulkLoad(
    entries: GroupNode<TRow, TRowId, TColumns>[],
    preserveInsertionShape: boolean,
  ): MeasuredGroupTree<TRow, TRowId, TColumns> {
    if (this.#root !== null)
      throw new Error("Bulk loading requires an empty group tree.");
    if (entries.length === 0) return this;
    type Node = MeasuredNode<TRow, TRowId, TColumns>;
    const byId = this.#byId.asTransient();
    const finish = (
      entry: GroupNode<TRow, TRowId, TColumns>,
      left: Node | null,
      right: Node | null,
    ): Node => {
      byId.set(entry.groupId, entry);
      return measuredNode(entry, left, right, this.#instrumentation);
    };
    let root: Node | null;
    if (preserveInsertionShape) {
      // The order-statistic tree also breaks ties by lexicographic string ID.
      root = foldInsertedOrderStatisticTree(
        entries,
        (entry) => entry.groupId,
        this.#compare,
        finish,
      );
    } else {
      entries.sort((left, right) => this.#compareEntries(left, right));
      const build = (start: number, end: number): Node | null => {
        if (start === end) return null;
        const middle = Math.floor((start + end) / 2);
        return finish(
          entries[middle]!,
          build(start, middle),
          build(middle + 1, end),
        );
      };
      root = build(0, entries.length);
    }
    return new PersistentMeasuredGroupTree(
      root,
      byId.freeze(),
      this.#compare,
      this.#instrumentation,
    );
  }

  #insert(
    root: MeasuredNode<TRow, TRowId, TColumns> | null,
    entry: GroupNode<TRow, TRowId, TColumns>,
  ): MeasuredNode<TRow, TRowId, TColumns> {
    if (root === null)
      return measuredNode(entry, null, null, this.#instrumentation);
    const comparison = this.#compareEntries(entry, root.entry);
    return comparison < 0
      ? measuredBalance(
          measuredNode(
            root.entry,
            this.#insert(root.left, entry),
            root.right,
            this.#instrumentation,
          ),
          this.#instrumentation,
        )
      : measuredBalance(
          measuredNode(
            root.entry,
            root.left,
            this.#insert(root.right, entry),
            this.#instrumentation,
          ),
          this.#instrumentation,
        );
  }

  #extractMinimum(
    root: MeasuredNode<TRow, TRowId, TColumns>,
  ): readonly [
    MeasuredNode<TRow, TRowId, TColumns>,
    MeasuredNode<TRow, TRowId, TColumns> | null,
  ] {
    if (root.left === null) return [root, root.right];
    const [minimum, left] = this.#extractMinimum(root.left);
    return [
      minimum,
      measuredBalance(
        measuredNode(root.entry, left, root.right, this.#instrumentation),
        this.#instrumentation,
      ),
    ];
  }

  #remove(
    root: MeasuredNode<TRow, TRowId, TColumns> | null,
    entry: GroupNode<TRow, TRowId, TColumns>,
  ): MeasuredNode<TRow, TRowId, TColumns> | null {
    if (root === null) return null;
    const comparison = this.#compareEntries(entry, root.entry);
    if (comparison < 0)
      return measuredBalance(
        measuredNode(
          root.entry,
          this.#remove(root.left, entry),
          root.right,
          this.#instrumentation,
        ),
        this.#instrumentation,
      );
    if (comparison > 0)
      return measuredBalance(
        measuredNode(
          root.entry,
          root.left,
          this.#remove(root.right, entry),
          this.#instrumentation,
        ),
        this.#instrumentation,
      );
    if (root.left === null) return root.right;
    if (root.right === null) return root.left;
    const [minimum, right] = this.#extractMinimum(root.right);
    return measuredBalance(
      measuredNode(minimum.entry, root.left, right, this.#instrumentation),
      this.#instrumentation,
    );
  }

  insertOrReplace(
    entry: GroupNode<TRow, TRowId, TColumns>,
  ): MeasuredGroupTree<TRow, TRowId, TColumns> {
    const previous = this.#byId.get(entry.groupId);
    if (previous === entry) return this;
    const without =
      previous === undefined ? this.#root : this.#remove(this.#root, previous);
    return new PersistentMeasuredGroupTree(
      this.#insert(without, entry),
      this.#byId.set(entry.groupId, entry),
      this.#compare,
      this.#instrumentation,
    );
  }

  replaceAggregates(
    entry: GroupNode<TRow, TRowId, TColumns>,
  ): MeasuredGroupTree<TRow, TRowId, TColumns> {
    // No rotation or visibility measurement is needed. Preserve each AVL
    // node's measure, including its counts for every expansion policy.
    type Node = MeasuredNode<TRow, TRowId, TColumns>;
    const replace = (node: Node | null): Node => {
      if (!node) throw new Error("Missing group during aggregate replacement.");
      if (this.#instrumentation) this.#instrumentation.work.groupNodesCopied++;
      if (node.entry.groupId === entry.groupId)
        return Object.freeze({ ...node, entry });
      return this.#compareEntries(entry, node.entry) < 0
        ? Object.freeze({ ...node, left: replace(node.left) })
        : Object.freeze({ ...node, right: replace(node.right) });
    };
    return new PersistentMeasuredGroupTree(
      replace(this.#root),
      this.#byId.set(entry.groupId, entry),
      this.#compare,
      this.#instrumentation,
    );
  }

  remove(groupId: PretableGroupId): MeasuredGroupTree<TRow, TRowId, TColumns> {
    const previous = this.#byId.get(groupId);
    if (previous === undefined) return this;
    return new PersistentMeasuredGroupTree(
      this.#remove(this.#root, previous),
      this.#byId.delete(groupId),
      this.#compare,
      this.#instrumentation,
    );
  }

  *entries(): IterableIterator<GroupNode<TRow, TRowId, TColumns>> {
    function* walk<A extends object, B extends PretableRowId, C>(
      node: MeasuredNode<A, B, C> | null,
    ): IterableIterator<GroupNode<A, B, C>> {
      if (node === null) return;
      yield* walk(node.left);
      yield node.entry;
      yield* walk(node.right);
    }
    yield* walk(this.#root);
  }

  select(index: number, policy: PretableExpansionDefault) {
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= countForPolicy(this.measure, policy)
    )
      return undefined;
    let node = this.#root;
    let remaining = index;
    while (node !== null) {
      const left = countForPolicy(node.left?.measure ?? EMPTY_COUNTS, policy);
      const own = countForPolicy(node.entry.counts, policy);
      if (remaining < left) node = node.left;
      else if (remaining < left + own)
        return { entry: node.entry, offset: remaining - left };
      else {
        remaining -= left + own;
        node = node.right;
      }
    }
    return undefined;
  }

  measureBefore(
    groupId: PretableGroupId,
    policy: PretableExpansionDefault,
  ): number | undefined {
    const entry = this.#byId.get(groupId);
    if (entry === undefined) return undefined;
    let node = this.#root;
    let result = 0;
    while (node !== null) {
      const comparison = this.#compareEntries(entry, node.entry);
      if (comparison < 0) node = node.left;
      else {
        result += countForPolicy(node.left?.measure ?? EMPTY_COUNTS, policy);
        if (comparison === 0) return result;
        result += countForPolicy(node.entry.counts, policy);
        node = node.right;
      }
    }
    return undefined;
  }

  selectData(index: number, policy: PretableExpansionDefault) {
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= dataCountForPolicy(this.measure, policy)
    )
      return undefined;
    let node = this.#root;
    let remaining = index;
    while (node !== null) {
      const left = dataCountForPolicy(
        node.left?.measure ?? EMPTY_COUNTS,
        policy,
      );
      const own = dataCountForPolicy(node.entry.counts, policy);
      if (remaining < left) node = node.left;
      else if (remaining < left + own)
        return { entry: node.entry, offset: remaining - left };
      else {
        remaining -= left + own;
        node = node.right;
      }
    }
    return undefined;
  }

  dataBefore(
    groupId: PretableGroupId,
    policy: PretableExpansionDefault,
  ): number | undefined {
    const entry = this.#byId.get(groupId);
    if (entry === undefined) return undefined;
    let node = this.#root;
    let result = 0;
    while (node !== null) {
      const comparison = this.#compareEntries(entry, node.entry);
      if (comparison < 0) node = node.left;
      else {
        result += dataCountForPolicy(
          node.left?.measure ?? EMPTY_COUNTS,
          policy,
        );
        if (comparison === 0) return result;
        result += dataCountForPolicy(node.entry.counts, policy);
        node = node.right;
      }
    }
    return undefined;
  }

  visitRange(
    start: number,
    end: number,
    policy: PretableExpansionDefault,
    visitor: (
      entry: GroupNode<TRow, TRowId, TColumns>,
      start: number,
      end: number,
    ) => void,
    diagnostics: MutableVisibleRangeDiagnostics,
  ): void {
    const size = countForPolicy(this.measure, policy);
    const from = Math.max(0, Math.min(size, start));
    const to = Math.max(0, Math.min(size, end));
    const walk = (
      node: MeasuredNode<TRow, TRowId, TColumns> | null,
      offset: number,
    ): void => {
      if (node === null || from >= to) return;
      const subtreeCount = countForPolicy(node.measure, policy);
      if (to <= offset || from >= offset + subtreeCount) return;
      diagnostics.measuredNodeVisits += 1;

      const leftCount = countForPolicy(
        node.left?.measure ?? EMPTY_COUNTS,
        policy,
      );
      const ownStart = offset + leftCount;
      const ownCount = countForPolicy(node.entry.counts, policy);
      const ownEnd = ownStart + ownCount;
      if (from < ownStart) walk(node.left, offset);
      if (from < ownEnd && to > ownStart) {
        visitor(
          node.entry,
          Math.max(0, from - ownStart),
          Math.min(ownCount, to - ownStart),
        );
      }
      if (to > ownEnd) walk(node.right, ownEnd);
    };
    walk(this.#root, 0);
  }
}

function instrumentMeasuredGroupTree<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  tree: MeasuredGroupTree<TRow, TRowId, TColumns>,
  instrumentation: LocalRowModelInstrumentation | undefined,
): MeasuredGroupTree<TRow, TRowId, TColumns> {
  return tree instanceof PersistentMeasuredGroupTree
    ? tree.withInstrumentation(instrumentation)
    : tree;
}

function effectiveExpanded<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  node: GroupNode<TRow, TRowId, TColumns>,
  policy: PretableExpansionDefault,
): boolean {
  if (node.override !== undefined) return node.override;
  if (policy.kind === "expanded") return true;
  if (policy.kind === "collapsed") return false;
  return node.depth <= policy.depth;
}

function createLeafTree<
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

function createChildTree<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  queryPlan: CompiledQuery<TColumns>,
  level: number,
  instrumentation?: LocalRowModelInstrumentation,
) {
  return new PersistentMeasuredGroupTree<TRow, TRowId, TColumns>(
    null,
    instrumentPersistentMap(createPersistentMap(), instrumentation),
    (left, right) =>
      queryPlan.compareGroupKeys(level, left.path[level]!, right.path[level]!),
    instrumentation,
  );
}

type RuntimeAggregateLeaf = {
  readonly columnId: string;
  readonly aggregate:
    | BuiltinAggregatorName
    | PretableAggregator<object, unknown, unknown, unknown>;
  readonly allLeaf: AggregateTreeLeaf<PretableRowId, object, unknown, unknown>;
};

type AggregateLeafDependency = {
  readonly sourceOrder: number;
  readonly sortKeys: readonly { columnId: string; value: unknown }[];
};

function compareAggregateLeaves<TColumns>(
  queryPlan: CompiledQuery<TColumns>,
  left: AggregateTreeLeaf<PretableRowId, object, unknown, unknown>,
  right: AggregateTreeLeaf<PretableRowId, object, unknown, unknown>,
): number {
  const leftDependency = left.dependency as AggregateLeafDependency;
  const rightDependency = right.dependency as AggregateLeafDependency;
  // The dependency carries the row's sort keys (resolved at evaluation), so
  // a comparison is property reads only — no store gets on this slice-hot
  // path (the measured grouped-gate regression was per-comparison WeakMap
  // resolution).
  return compareWithSortKeys(
    queryPlan,
    {
      rowId: left.id,
      row: left.row,
      sourceOrder: leftDependency.sourceOrder,
    } as never,
    leftDependency.sortKeys as never,
    {
      rowId: right.id,
      row: right.row,
      sourceOrder: rightDependency.sourceOrder,
    } as never,
    rightDependency.sortKeys as never,
  );
}

/**
 * Kind-aware aggregate root construction (#500 cycle 2 decision A):
 * `sum`/`avg`/`count` get an O(1) scalar accumulator cell; `min`/`max` (no
 * inverse) and custom aggregators (fold order is observable — associativity
 * is the only validated law) keep the ordered tree.
 */
function emptyAggregateRoot<TColumns>(
  queryPlan: CompiledQuery<TColumns>,
  leaf: RuntimeAggregateLeaf,
): AnyAggregateTree {
  if (isScalarBuiltinAggregator(leaf.aggregate)) {
    return createScalarAggregateCell({
      columnId: leaf.columnId,
      aggregator: leaf.aggregate,
    });
  }
  return emptyOrderedAggregateRoot(queryPlan, leaf);
}

function emptyOrderedAggregateRoot<TColumns>(
  queryPlan: CompiledQuery<TColumns>,
  leaf: RuntimeAggregateLeaf,
): AnyAggregateTree {
  const factory = createAggregateTree as unknown as (options: {
    readonly columnId: string;
    readonly aggregator:
      | BuiltinAggregatorName
      | PretableAggregator<object, unknown, unknown, unknown>;
    readonly compare: (
      left: AggregateTreeLeaf<PretableRowId, object, unknown, unknown>,
      right: AggregateTreeLeaf<PretableRowId, object, unknown, unknown>,
    ) => number;
  }) => AnyAggregateTree;
  return factory({
    columnId: leaf.columnId,
    aggregator: leaf.aggregate,
    compare: (left, right) => compareAggregateLeaves(queryPlan, left, right),
  });
}

function updateAggregateRoots<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  roots: AggregateRoots,
  queryPlan: CompiledQuery<TColumns>,
  record: RowRecord<TRow, TRowId, TColumns>,
  operation: "insert" | "remove",
  /**
   * The row's filter verdict, supplied by the caller. Filtered aggregation is
   * membership in the `filtered` tree — there is no per-leaf flag — so this is
   * the single bit that decides insert vs remove there.
   */
  filterPasses: boolean,
  /** The model-lifetime population choice; true selects the all-row root. */
  aggregateFilteredRows: boolean,
  modelOperation: PretableRowModelOperation,
  instrumentation?: LocalRowModelInstrumentation,
): AggregateRoots {
  // C1 (#500 cycle 2): only the population `aggregateRecord` reads is built.
  // The other root was write-only — constructed on every insert, finalized
  // never. Membership in the post-filter population is `filterPasses`: on
  // insert the row's verdict under this index's plan, on remove the verdict
  // it was INSERTED under (see `mutatePath`), so the inverse unwinds exactly
  // what was accumulated.
  const member = aggregateFilteredRows || filterPasses;
  if (!member) return roots;
  const selected = new Map(aggregateFilteredRows ? roots.all : roots.filtered);
  for (const leaf of record.metadata
    .aggregateLeaves as unknown as readonly RuntimeAggregateLeaf[]) {
    try {
      const root = instrumentAggregateTree(
        selected.get(leaf.columnId) ?? emptyAggregateRoot(queryPlan, leaf),
        instrumentation,
      );
      selected.set(
        leaf.columnId,
        operation === "insert"
          ? root.insertOrReplace(leaf.allLeaf)
          : // The removal record carries the originally-inserted value on
            // `allLeaf` — the exact operand a scalar cell's inverse needs.
            root.remove(record.rowId, leaf.allLeaf),
      );
    } catch (cause) {
      if (cause instanceof PretableRowModelError) throw cause;
      throw new PretableRowModelError(
        "aggregator-failed",
        `The aggregate for column ${leaf.columnId} failed.`,
        {
          operation: modelOperation,
          rowId: record.rowId,
          columnId: leaf.columnId,
          cause,
        },
      );
    }
  }
  return Object.freeze(
    aggregateFilteredRows
      ? { all: selected, filtered: EMPTY_AGGREGATE_ROOT_MAP }
      : { all: EMPTY_AGGREGATE_ROOT_MAP, filtered: selected },
  );
}

const EMPTY_AGGREGATE_ROOT_MAP: ReadonlyMap<string, AnyAggregateTree> =
  new Map();

function structurallyEqual(
  left: unknown,
  right: unknown,
  seen = new WeakMap<object, WeakSet<object>>(),
): boolean {
  if (Object.is(left, right)) return true;
  if (
    left === null ||
    right === null ||
    typeof left !== "object" ||
    typeof right !== "object"
  ) {
    return false;
  }
  let rights = seen.get(left);
  if (rights?.has(right)) return true;
  if (rights === undefined) {
    rights = new WeakSet();
    seen.set(left, rights);
  }
  rights.add(right);
  if (left instanceof Date || right instanceof Date) {
    return (
      left instanceof Date &&
      right instanceof Date &&
      Object.is(left.getTime(), right.getTime())
    );
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => structurallyEqual(value, right[index], seen))
    );
  }
  if (left instanceof Map || right instanceof Map) {
    if (!(left instanceof Map) || !(right instanceof Map)) return false;
    if (left.size !== right.size) return false;
    const unmatched = Array.from(right.entries());
    return Array.from(left.entries()).every(([leftKey, leftValue]) => {
      const index = unmatched.findIndex(
        ([rightKey, rightValue]) =>
          structurallyEqual(leftKey, rightKey, seen) &&
          structurallyEqual(leftValue, rightValue, seen),
      );
      if (index < 0) return false;
      unmatched.splice(index, 1);
      return true;
    });
  }
  if (left instanceof Set || right instanceof Set) {
    if (!(left instanceof Set) || !(right instanceof Set)) return false;
    if (left.size !== right.size) return false;
    const unmatched = Array.from(right.values());
    return Array.from(left.values()).every((leftValue) => {
      const index = unmatched.findIndex((rightValue) =>
        structurallyEqual(leftValue, rightValue, seen),
      );
      if (index < 0) return false;
      unmatched.splice(index, 1);
      return true;
    });
  }
  if (
    Object.getPrototypeOf(left) !== Object.getPrototypeOf(right) ||
    (Object.getPrototypeOf(left) !== Object.prototype &&
      Object.getPrototypeOf(left) !== null)
  ) {
    return false;
  }
  const leftKeys = Reflect.ownKeys(left);
  const rightKeys = Reflect.ownKeys(right);
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every(
      (key) =>
        Object.hasOwn(right, key) &&
        structurallyEqual(
          Reflect.get(left, key),
          Reflect.get(right, key),
          seen,
        ),
    )
  );
}

class GroupAggregatorError extends PretableRowModelError {
  readonly name = "GroupAggregatorError";
  readonly groupId: PretableGroupId;
  readonly groupValues: readonly unknown[];

  constructor(
    operation: PretableRowModelOperation,
    rowId: PretableRowId | undefined,
    columnId: string,
    groupId: PretableGroupId,
    groupValues: readonly unknown[],
    cause: unknown,
  ) {
    super(
      "aggregator-failed",
      `Finalizing the aggregate for column ${columnId} failed in group ${groupId}.`,
      { operation, rowId, columnId, cause },
    );
    this.groupId = groupId;
    this.groupValues = Object.freeze([...groupValues]);
  }
}

function aggregateRecord(
  roots: AggregateRoots,
  allPopulation: boolean,
  previous: Readonly<Record<string, unknown>> | undefined,
  operation: PretableRowModelOperation,
  rowId: PretableRowId | undefined,
  groupId: PretableGroupId,
  groupValues: readonly unknown[],
): Readonly<Record<string, unknown>> {
  const selected = allPopulation ? roots.all : roots.filtered;
  const values: Record<string, unknown> = {};
  let same = previous !== undefined;
  for (const [columnId, tree] of selected) {
    let finalized: unknown;
    try {
      finalized = tree.finalize();
    } catch (cause) {
      if (cause instanceof PretableRowModelError) throw cause;
      throw new GroupAggregatorError(
        operation,
        rowId,
        columnId,
        groupId,
        groupValues,
        cause,
      );
    }
    const value = structurallyEqual(previous?.[columnId], finalized)
      ? previous?.[columnId]
      : finalized;
    values[columnId] = value;
    if (!Object.is(previous?.[columnId], value)) same = false;
  }
  if (previous !== undefined && Object.keys(previous).length !== selected.size)
    same = false;
  return same ? previous! : Object.freeze(values);
}

function makePublicGroup<TColumns>(
  source: Omit<PretableGroupRow<TColumns>, "expanded">,
  expanded: boolean,
  previous: PretableGroupRow<TColumns> | undefined,
): PretableGroupRow<TColumns> {
  if (
    previous !== undefined &&
    previous.expanded === expanded &&
    previous.childCount === source.childCount &&
    previous.aggregates === source.aggregates &&
    Object.is(previous.value, source.value)
  )
    return previous;
  return Object.freeze({ ...source, expanded }) as PretableGroupRow<TColumns>;
}

interface FinishContext<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
> {
  readonly queryPlan: CompiledQuery<TColumns>;
  readonly levelCount: number;
  readonly aggregateFilteredRows: boolean;
  readonly reusable: PersistentMap<
    PretableGroupId,
    GroupNode<TRow, TRowId, TColumns>
  >;
  readonly operation: PretableRowModelOperation;
  readonly instrumentation?: LocalRowModelInstrumentation;
}

function finishNode<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  node: Omit<
    GroupNode<TRow, TRowId, TColumns>,
    "aggregates" | "publicCollapsed" | "publicExpanded" | "counts"
  >,
  context: FinishContext<TRow, TRowId, TColumns>,
  triggerRowId: TRowId | undefined,
  stableCounts?: PolicyCounts,
): GroupNode<TRow, TRowId, TColumns> {
  const previous = context.reusable.get(node.groupId);
  if (previous !== undefined && context.instrumentation !== undefined)
    context.instrumentation.work.groupNodesCopied += 1;
  const aggregates = aggregateRecord(
    node.aggregateRoots,
    context.aggregateFilteredRows,
    previous?.aggregates,
    context.operation,
    triggerRowId,
    node.groupId,
    node.path.map((entry) => entry.value),
  );
  let counts = stableCounts;
  if (counts === undefined) {
    const descendants =
      node.depth === context.levelCount - 1
        ? (Object.freeze({
            collapsed: node.leaves.size,
            expanded: node.leaves.size,
            throughDepth: Object.freeze(
              Array(context.levelCount).fill(node.leaves.size),
            ),
            data: node.leaves.size,
            dataCollapsed: node.leaves.size,
            dataExpanded: node.leaves.size,
            dataThroughDepth: Object.freeze(
              Array(context.levelCount).fill(node.leaves.size),
            ),
          }) as PolicyCounts)
        : node.children.measure;
    counts = groupCounts(
      node.depth,
      context.levelCount,
      node.override,
      descendants,
    );
  }
  const source = {
    kind: "group" as const,
    groupId: node.groupId,
    depth: node.depth,
    columnId: node.columnId,
    value: node.value,
    childCount: node.filteredCount,
    aggregates,
  } as Omit<PretableGroupRow<TColumns>, "expanded">;
  const publicCollapsed = makePublicGroup(
    source,
    false,
    previous?.publicCollapsed,
  );
  const publicExpanded = makePublicGroup(
    source,
    true,
    previous?.publicExpanded,
  );
  return Object.freeze({
    ...node,
    aggregates,
    publicCollapsed,
    publicExpanded,
    counts,
  });
}

interface MutationState<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
> {
  rootsByKey: PersistentMap<string, GroupNode<TRow, TRowId, TColumns>>;
  roots: MeasuredGroupTree<TRow, TRowId, TColumns>;
  groups: PersistentMap<PretableGroupId, GroupNode<TRow, TRowId, TColumns>>;
  rowParents: PersistentMap<TRowId, PretableGroupId>;
}

const EMPTY_AGGREGATE_ROOTS: AggregateRoots = Object.freeze({
  all: EMPTY_AGGREGATE_ROOT_MAP,
  filtered: EMPTY_AGGREGATE_ROOT_MAP,
});

function mutatePath<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  state: MutationState<TRow, TRowId, TColumns>,
  record: RowRecord<TRow, TRowId, TColumns>,
  operation: "insert" | "remove",
  context: FinishContext<TRow, TRowId, TColumns>,
  /**
   * On `"insert"` the row's verdict under the index's plan; on `"remove"` the
   * verdict the row was INSERTED under (its membership in the previous
   * index), so `filteredCount` unwinds exactly what it counted.
   */
  filterPasses: boolean,
  buildParents?: TransientMap<TRowId, PretableGroupId>,
): void {
  const metadata = record.metadata;
  const path = metadata.groupPath;
  if (path.length === 0) return;
  const pathKeys = path.map((entry) =>
    encodeGroupValue(entry.value, {
      operation: context.operation,
      rowId: record.rowId,
      columnId: entry.columnId,
    }),
  );

  const visit = (
    depth: number,
    parentGroupId: PretableGroupId | undefined,
    previous: GroupNode<TRow, TRowId, TColumns> | undefined,
  ): GroupNode<TRow, TRowId, TColumns> | undefined => {
    const entry = path[depth]!;
    const groupPath = Object.freeze(path.slice(0, depth + 1));
    const groupId = makeGroupId(groupPath);
    const leafLevel = depth === path.length - 1;
    let childrenByKey = instrumentPersistentMap(
      previous?.childrenByKey ??
        createPersistentMap<string, GroupNode<TRow, TRowId, TColumns>>(),
      context.instrumentation,
    );
    let children = instrumentMeasuredGroupTree(
      previous?.children ??
        createChildTree<TRow, TRowId, TColumns>(
          context.queryPlan,
          depth + 1,
          context.instrumentation,
        ),
      context.instrumentation,
    );
    let leaves = instrumentOrderStatisticTree(
      previous?.leaves ??
        createLeafTree<TRow, TRowId, TColumns>(context.queryPlan),
      context.instrumentation,
    );

    if (leafLevel) {
      leaves =
        operation === "insert" && filterPasses
          ? leaves.insertOrReplace(orderedRowEntry(context.queryPlan, record))
          : leaves.remove(record.rowId);
    } else {
      const childKey = pathKeys[depth + 1]!;
      const oldChild = childrenByKey.get(childKey);
      const nextChild = visit(depth + 1, groupId, oldChild);
      childrenByKey =
        nextChild === undefined
          ? childrenByKey.delete(childKey)
          : childrenByKey.set(childKey, nextChild);
      children = oldChild?.filteredCount
        ? children.remove(oldChild.groupId)
        : children;
      if (nextChild?.filteredCount)
        children = children.insertOrReplace(nextChild);
    }

    const filteredCount =
      (previous?.filteredCount ?? 0) +
      (filterPasses ? (operation === "insert" ? 1 : -1) : 0);
    const allCount =
      (previous?.allCount ?? 0) + (operation === "insert" ? 1 : -1);
    if (allCount === 0) {
      state.groups = state.groups.delete(groupId);
      return undefined;
    }
    const aggregateRoots = updateAggregateRoots(
      previous?.aggregateRoots ?? EMPTY_AGGREGATE_ROOTS,
      context.queryPlan,
      record,
      operation,
      filterPasses,
      context.aggregateFilteredRows,
      context.operation,
      context.instrumentation,
    );
    const override = previous?.override;
    const next = finishNode(
      {
        groupId,
        path: groupPath,
        pathKeys: Object.freeze(pathKeys.slice(0, depth + 1)),
        depth,
        columnId: entry.columnId,
        value: previous === undefined ? entry.value : previous.value,
        key: pathKeys[depth]!,
        parentGroupId,
        override,
        childrenByKey,
        children,
        leaves,
        filteredCount,
        allCount,
        aggregateRoots,
      },
      context,
      record.rowId,
    );
    state.groups = state.groups.set(groupId, next);
    return next;
  };

  const rootKey = pathKeys[0]!;
  const oldRoot = state.rootsByKey.get(rootKey);
  const nextRoot = visit(0, undefined, oldRoot);
  state.rootsByKey =
    nextRoot === undefined
      ? state.rootsByKey.delete(rootKey)
      : state.rootsByKey.set(rootKey, nextRoot);
  if (oldRoot?.filteredCount) state.roots = state.roots.remove(oldRoot.groupId);
  if (nextRoot?.filteredCount)
    state.roots = state.roots.insertOrReplace(nextRoot);
  if (operation === "remove") {
    state.rowParents = state.rowParents.delete(record.rowId);
  } else {
    const parent = makeGroupId(path);
    if (buildParents) buildParents.set(record.rowId, parent);
    else state.rowParents = state.rowParents.set(record.rowId, parent);
  }
}

function rootFromState<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  state: MutationState<TRow, TRowId, TColumns>,
  context: FinishContext<TRow, TRowId, TColumns>,
): GroupIndexRoot<TRow, TRowId, TColumns> {
  const root = Object.freeze({
    levelCount: context.levelCount,
    queryPlan: context.queryPlan,
    aggregateFilteredRows: context.aggregateFilteredRows,
    ...state,
    counts: state.roots.measure,
  });
  if (context.instrumentation !== undefined)
    groupIndexInstrumentation.set(root, context.instrumentation);
  return root;
}

type AnyTransientAggregateTree = DeferredMeasureTransientAggregateTree<
  PretableRowId,
  object,
  unknown,
  unknown,
  unknown
>;

interface MutableAggregateRoots {
  readonly all: Map<string, AnyTransientAggregateTree>;
  readonly filtered: Map<string, AnyTransientAggregateTree>;
}

interface MutableBuildNode<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
> {
  readonly groupId: PretableGroupId;
  readonly path: readonly CompiledGroupKey<TColumns>[];
  readonly pathKeys: readonly string[];
  readonly depth: number;
  readonly columnId: string;
  readonly value: unknown;
  readonly key: string;
  readonly parentGroupId: PretableGroupId | undefined;
  readonly override: boolean | undefined;
  readonly childrenByKey: Map<string, MutableBuildNode<TRow, TRowId, TColumns>>;
  leaves:
    | TransientOrderStatisticTree<
        TRowId,
        OrderedRowEntry<TRow, TRowId, TColumns>,
        number
      >
    | undefined;
  readonly aggregateRoots: MutableAggregateRoots;
  filteredCount: number;
  allCount: number;
  triggerRowId: TRowId | undefined;
  finished: GroupNode<TRow, TRowId, TColumns> | undefined;
}

export interface GroupIndexBuildDraft<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
> {
  readonly pendingFinalizationCount: number;
  insert(record: RowRecord<TRow, TRowId, TColumns>): void;
  /**
   * Performs at most one seal unit: one ROW of aggregate measures (spanning
   * all tree-backed aggregated columns of the active node's selected
   * population root), a child edge, or a node finalize. A unit is a row, not
   * a cell (#500); scalar sum/avg/count columns accumulate inline at insert
   * and charge no seal units at all (#500 cycle 2).
   */
  sealStep(): boolean;
  /** Seal the entire initial build, bulk loading eligible sibling sets. */
  sealSynchronously(): void;
  finish(): GroupIndexRoot<TRow, TRowId, TColumns>;
  release(): void;
}

// Custom aggregators keep the incremental builder's callback order.
export function hasOnlyBuiltinAggregates<TColumns>(
  plan: CompiledQuery<TColumns>,
): boolean {
  return (plan.derivations as readonly { aggregate?: unknown }[]).every(
    ({ aggregate }) => aggregate === undefined || typeof aggregate === "string",
  );
}

function defaultNumericColumnIds<TColumns>(
  plan: CompiledQuery<TColumns>,
): Set<string> {
  const ids = new Set<string>();
  for (const column of plan.derivations as readonly {
    id: string;
    type: string;
    compare?: unknown;
  }[]) {
    if (column.type === "number" && !column.compare) ids.add(column.id);
  }
  return ids;
}

/**
 * Unpublished grouped index builder. It owns transient leaves, aggregate
 * trees, and membership maps for the unpublished initial rebuild, then seals
 * group nodes bottom-up, synchronously or one unit at a time. Published revisions
 * continue to use the persistent changed-path updater below.
 */
export function createGroupIndexBuildDraft<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(options: {
  readonly queryPlan: CompiledQuery<TColumns>;
  readonly aggregateFilteredRows: boolean;
  readonly operation: PretableRowModelOperation;
  readonly reusable?: GroupIndexRoot<TRow, TRowId, TColumns>;
  /** Only when rebuilding identical records with unchanged group paths. */
  readonly carriedRowParents?: PersistentMap<TRowId, PretableGroupId>;
  readonly packedIds?: boolean;
  readonly overrides: PersistentMap<PretableGroupId, boolean>;
  readonly instrumentation?: LocalRowModelInstrumentation;
}): GroupIndexBuildDraft<TRow, TRowId, TColumns> {
  const { queryPlan, aggregateFilteredRows, operation, instrumentation } =
    options;
  const levelCount = queryPlan.query.rowGroups.length;
  const rootsByKey = new Map<
    string,
    MutableBuildNode<TRow, TRowId, TColumns>
  >();
  const nodes: MutableBuildNode<TRow, TRowId, TColumns>[] = [];
  const rowParents = options.carriedRowParents
    ? undefined
    : instrumentPersistentMap(
        createPackedMap<TRowId, PretableGroupId>(),
        instrumentation,
      ).asTransient();
  const groups = instrumentPersistentMap(
    createPersistentMap<PretableGroupId, GroupNode<TRow, TRowId, TColumns>>(),
    instrumentation,
  ).asTransient();
  const context: FinishContext<TRow, TRowId, TColumns> = {
    queryPlan,
    levelCount,
    aggregateFilteredRows,
    reusable: options.reusable?.groups ?? createPersistentMap(),
    operation,
    instrumentation,
  };
  // Keep empty containers local to this plan and its instrumentation. Each
  // group gets its own transient only when its first entry arrives.
  const emptyLeaves = instrumentOrderStatisticTree(
    createLeafTree<TRow, TRowId, TColumns>(queryPlan, options.packedIds),
    instrumentation,
  );
  const emptyChildrenByKey = instrumentPersistentMap(
    createPersistentMap<string, GroupNode<TRow, TRowId, TColumns>>(),
    instrumentation,
  );
  // Group comparison depends on the child level.
  const emptyChildren: PersistentMeasuredGroupTree<TRow, TRowId, TColumns>[] =
    [];
  const emptyChildTree = (level: number) =>
    (emptyChildren[level] ??= createChildTree<TRow, TRowId, TColumns>(
      queryPlan,
      level,
      instrumentation,
    ));
  let root: GroupIndexRoot<TRow, TRowId, TColumns> | undefined;
  let released = false;
  let sealingStarted = false;
  let pendingUnits = 0;
  let activeNode: MutableBuildNode<TRow, TRowId, TColumns> | undefined;
  let activeChildIterator:
    | Iterator<readonly [string, MutableBuildNode<TRow, TRowId, TColumns>]>
    | undefined;
  let activeChildrenByKey:
    | ReturnType<
        PersistentMap<string, GroupNode<TRow, TRowId, TColumns>>["asTransient"]
      >
    | undefined;
  const activeTree = () =>
    emptyChildTree(activeNode === undefined ? 0 : activeNode.depth + 1);
  let siblingBuild:
    | ReturnType<
        PersistentMeasuredGroupTree<TRow, TRowId, TColumns>["startSiblingBuild"]
      >
    | undefined;
  let activeMeasuredChildren:
    MeasuredGroupTree<TRow, TRowId, TColumns> | undefined;

  const assertActive = () => {
    if (released) throw new Error("Released grouped index build draft.");
  };

  const createMutableNode = (
    path: readonly CompiledGroupKey<TColumns>[],
    pathKeys: readonly string[],
    parentGroupId: PretableGroupId | undefined,
  ): MutableBuildNode<TRow, TRowId, TColumns> => {
    const entry = path[path.length - 1]!;
    const groupId = makeGroupId(path);
    const node: MutableBuildNode<TRow, TRowId, TColumns> = {
      groupId,
      path,
      pathKeys,
      depth: path.length - 1,
      columnId: entry.columnId,
      value: entry.value,
      key: pathKeys[pathKeys.length - 1]!,
      parentGroupId,
      override: options.overrides.get(groupId),
      childrenByKey: new Map(),
      leaves: undefined,
      aggregateRoots: { all: new Map(), filtered: new Map() },
      filteredCount: 0,
      allCount: 0,
      triggerRowId: undefined,
      finished: undefined,
    };
    nodes.push(node);
    // One unit seals this node and one installs its parent/root edge.
    pendingUnits += 2;
    return node;
  };

  const createRootDraft = (
    leaf: RuntimeAggregateLeaf,
  ): AnyTransientAggregateTree => {
    if (isScalarBuiltinAggregator(leaf.aggregate)) {
      return createTransientScalarAggregateCell(leaf.aggregate, leaf.columnId);
    }
    const root = emptyOrderedAggregateRoot(queryPlan, leaf);
    return createDeferredMeasureTransientAggregateTree(
      instrumentAggregateTree(root, instrumentation),
    );
  };

  const updateMutableAggregates = (
    node: MutableBuildNode<TRow, TRowId, TColumns>,
    record: RowRecord<TRow, TRowId, TColumns>,
    filterPasses: boolean,
  ): void => {
    // C1 (#500 cycle 2): only the SELECTED population root is built — the
    // other was write-only. A row outside the selected population
    // contributes nothing at all.
    if (!aggregateFilteredRows && !filterPasses) return;
    const selected = aggregateFilteredRows
      ? node.aggregateRoots.all
      : node.aggregateRoots.filtered;
    let grewAnyTree = false;
    for (const leaf of record.metadata
      .aggregateLeaves as unknown as readonly RuntimeAggregateLeaf[]) {
      try {
        let root = selected.get(leaf.columnId);
        if (root === undefined) {
          root = createRootDraft(leaf);
          selected.set(leaf.columnId, root);
        }
        const sizeBefore = root.size;
        root.insertOrReplace(leaf.allLeaf);
        // A scalar cell accumulates inline and holds NO deferred measures
        // (pendingMeasureCount stays 0), so it must charge no seal units —
        // only a grown ordered tree leaves work for the seal phase.
        if (root.size > sizeBefore && root.pendingMeasureCount > 0) {
          grewAnyTree = true;
        }
      } catch (cause) {
        if (cause instanceof PretableRowModelError) throw cause;
        throw new PretableRowModelError(
          "aggregator-failed",
          `The aggregate for column ${leaf.columnId} failed.`,
          {
            operation,
            rowId: record.rowId,
            columnId: leaf.columnId,
            cause,
          },
        );
      }
    }
    // One seal unit per (row, node), NOT per (row × column): sealing
    // advances every still-pending tree of the node by one measure, so a
    // row's deferred measures across ALL its tree-backed aggregated columns
    // drain together under a single charged unit (#500). Scalar-only rows
    // charge nothing (#500 cycle 2).
    if (grewAnyTree) pendingUnits += 1;
  };

  const finishRoot = (): GroupIndexRoot<TRow, TRowId, TColumns> =>
    rootFromState(
      {
        rootsByKey: activeChildrenByKey?.freeze() ?? emptyChildrenByKey,
        roots: activeMeasuredChildren!,
        groups: groups.freeze(),
        rowParents: options.carriedRowParents ?? rowParents!.freeze(),
      },
      context,
    );

  const finalizeActiveNode = (): void => {
    const mutable = activeNode!;
    const aggregateRoots: AggregateRoots = Object.freeze({
      all: new Map(
        [...mutable.aggregateRoots.all].map(([columnId, tree]) => [
          columnId,
          tree.freeze() as AnyAggregateTree,
        ]),
      ),
      filtered: new Map(
        [...mutable.aggregateRoots.filtered].map(([columnId, tree]) => [
          columnId,
          tree.freeze() as AnyAggregateTree,
        ]),
      ),
    });
    const finished = finishNode(
      {
        groupId: mutable.groupId,
        path: mutable.path,
        pathKeys: mutable.pathKeys,
        depth: mutable.depth,
        columnId: mutable.columnId,
        value: mutable.value,
        key: mutable.key,
        parentGroupId: mutable.parentGroupId,
        override: mutable.override,
        childrenByKey: activeChildrenByKey?.freeze() ?? emptyChildrenByKey,
        children: activeMeasuredChildren!,
        leaves: mutable.leaves?.freeze() ?? emptyLeaves,
        filteredCount: mutable.filteredCount,
        allCount: mutable.allCount,
        aggregateRoots,
      },
      context,
      mutable.triggerRowId,
    );
    mutable.finished = finished;
    groups.set(finished.groupId, finished);
    activeNode = undefined;
    activeChildIterator = undefined;
    activeChildrenByKey = undefined;
    activeMeasuredChildren = undefined;
  };

  /**
   * One seal unit = one ROW of deferred measures: every still-pending
   * aggregate tree of the active node — all tree-backed aggregated columns
   * of the selected population root — advances by exactly one measure per
   * call. The trees drain in lockstep, so a node consumes max(tree size)
   * units, which is the one-unit-per-(row, node) charge
   * `updateMutableAggregates` recorded. Scalar cells report zero pending
   * measures and are skipped (#500 cycle 2).
   * Resumability is preserved at row granularity: each call is one atomic
   * unit and the pending counts on the trees are the resume cursor (#500).
   */
  const sealActiveAggregate = (): boolean => {
    const mutable = activeNode!;
    let sealedAnyMeasure = false;
    for (const roots of [
      mutable.aggregateRoots.all,
      mutable.aggregateRoots.filtered,
    ]) {
      for (const [columnId, tree] of roots) {
        if (tree.pendingMeasureCount === 0) continue;
        try {
          tree.sealMeasureStep();
        } catch (cause) {
          if (cause instanceof PretableRowModelError) throw cause;
          throw new GroupAggregatorError(
            operation,
            mutable.triggerRowId,
            columnId,
            mutable.groupId,
            mutable.path.map((entry) => entry.value),
            cause,
          );
        }
        sealedAnyMeasure = true;
      }
    }
    if (!sealedAnyMeasure) return false;
    pendingUnits -= 1;
    return true;
  };

  // The default numeric comparator uses collation for mixed pairs. Even a
  // later transaction can introduce a non-transitive comparison, making
  // group lookup depend on the original AVL insertion paths.
  let defaultNumericColumns: Set<string> | undefined;
  const needsInsertionShape = (
    siblings: readonly GroupNode<TRow, TRowId, TColumns>[],
  ): boolean => {
    if (siblings.length < 2) return false;
    defaultNumericColumns ??= defaultNumericColumnIds(queryPlan);
    return defaultNumericColumns.has(siblings[0]!.columnId);
  };

  // The root level is the final sibling set, with no parent to finalize.
  // Only synchronous construction supplies a buffer. Cooperative callers
  // install each edge immediately so finishing a level never requires a sort.
  const advanceSeal = (
    siblings?: GroupNode<TRow, TRowId, TColumns>[],
  ): boolean => {
    if (root !== undefined) return true;
    if (activeChildIterator === undefined) {
      activeNode = nodes.pop();
      activeChildIterator = (activeNode?.childrenByKey ?? rootsByKey).entries();
    }

    if (activeNode !== undefined && sealActiveAggregate()) return false;
    const next = activeChildIterator.next();
    if (!next.done) {
      const [key, child] = next.value;
      const finished = child.finished;
      if (finished === undefined)
        throw new Error("Grouped index children must seal before parents.");
      activeChildrenByKey ??= emptyChildrenByKey.asTransient();
      activeChildrenByKey.set(key, finished);
      if (finished.filteredCount > 0) {
        if (siblings !== undefined) siblings.push(finished);
        else {
          siblingBuild ??= activeTree().startSiblingBuild();
          siblingBuild.insert(finished);
        }
      }
      pendingUnits -= 1;
      return false;
    }

    if (siblings !== undefined) {
      activeMeasuredChildren = activeTree().bulkLoad(
        siblings,
        needsInsertionShape(siblings),
      );
      siblings.length = 0;
    } else {
      activeMeasuredChildren = siblingBuild?.finish() ?? activeTree();
      siblingBuild = undefined;
    }
    if (activeNode === undefined) {
      root = finishRoot();
      return true;
    }
    finalizeActiveNode();
    pendingUnits -= 1;
    return false;
  };

  const draft: GroupIndexBuildDraft<TRow, TRowId, TColumns> = {
    get pendingFinalizationCount() {
      return pendingUnits;
    },
    insert(record) {
      assertActive();
      if (sealingStarted)
        throw new Error("Cannot insert after grouped index sealing started.");
      const path = record.metadata.groupPath;
      if (path.length === 0) return;
      // Computed once per record and spent locally on the three membership
      // decisions below (filteredCount, the filtered aggregate tree, and the
      // leaf tree) — which together ARE this index's record of the verdict.
      const filterPasses = filterVerdict(queryPlan, record as never);
      const pathKeys = path.map((entry) =>
        encodeGroupValue(entry.value, {
          operation,
          rowId: record.rowId,
          columnId: entry.columnId,
        }),
      );
      let children = rootsByKey;
      let parentGroupId: PretableGroupId | undefined;
      let current: MutableBuildNode<TRow, TRowId, TColumns> | undefined;
      for (let depth = 0; depth < path.length; depth += 1) {
        const key = pathKeys[depth]!;
        current = children.get(key);
        if (current === undefined) {
          current = createMutableNode(
            Object.freeze(path.slice(0, depth + 1)),
            Object.freeze(pathKeys.slice(0, depth + 1)),
            parentGroupId,
          );
          children.set(key, current);
        }
        current.allCount += 1;
        if (filterPasses) current.filteredCount += 1;
        updateMutableAggregates(current, record, filterPasses);
        current.triggerRowId = record.rowId;
        parentGroupId = current.groupId;
        children = current.childrenByKey;
      }
      if (filterPasses) {
        current!.leaves ??= emptyLeaves.asTransient();
        current!.leaves.insertOrReplace(orderedRowEntry(queryPlan, record));
      }
      rowParents?.set(record.rowId, current!.groupId);
    },
    sealStep() {
      assertActive();
      sealingStarted = true;
      return advanceSeal();
    },
    sealSynchronously() {
      assertActive();
      if (sealingStarted)
        throw new Error("Grouped index sealing already started.");
      sealingStarted = true;
      const siblings: GroupNode<TRow, TRowId, TColumns>[] = [];
      while (!advanceSeal(siblings)) {
        // Reuse one buffer across all levels, including the roots.
      }
    },
    finish() {
      assertActive();
      if (root === undefined)
        throw new Error("Grouped index build draft is not sealed.");
      return root;
    },
    release() {
      released = true;
      rootsByKey.clear();
      nodes.length = 0;
      activeNode = undefined;
      activeChildIterator = undefined;
      activeChildrenByKey = undefined;
      activeMeasuredChildren = undefined;
      siblingBuild = undefined;
      root = undefined;
    },
  };
  return draft;
}

export function createGroupIndex<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  records: readonly RowRecord<TRow, TRowId, TColumns>[],
  queryPlan: CompiledQuery<TColumns>,
  aggregateFilteredRows: boolean,
  overrides: PersistentMap<PretableGroupId, boolean>,
  operation: PretableRowModelOperation = "set-rows",
  reusable?: GroupIndexRoot<TRow, TRowId, TColumns>,
  instrumentation?: LocalRowModelInstrumentation,
): GroupIndexRoot<TRow, TRowId, TColumns> {
  const builder = createIncrementalGroupIndexBuilder<TRow, TRowId, TColumns>(
    queryPlan,
    aggregateFilteredRows,
    overrides,
    operation,
    reusable,
    instrumentation,
  );
  for (const record of records) builder.insert(record);
  return builder.finish();
}

/** Custom aggregates finalize the changed path after each source record. */
export function createIncrementalGroupIndexBuilder<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  queryPlan: CompiledQuery<TColumns>,
  aggregateFilteredRows: boolean,
  overrides: PersistentMap<PretableGroupId, boolean>,
  operation: PretableRowModelOperation = "set-rows",
  reusable?: GroupIndexRoot<TRow, TRowId, TColumns>,
  instrumentation?: LocalRowModelInstrumentation,
): Pick<GroupIndexBuildDraft<TRow, TRowId, TColumns>, "insert" | "finish"> {
  const levelCount = queryPlan.query.rowGroups.length;
  const rootsByKey = createPersistentMap<
    string,
    GroupNode<TRow, TRowId, TColumns>
  >();
  const state: MutationState<TRow, TRowId, TColumns> = {
    rootsByKey,
    roots: createChildTree(queryPlan, 0, instrumentation),
    groups: createPersistentMap(),
    rowParents: createPackedMap(),
  };
  // Only finish publishes parent IDs. Fork lazily so later inserts cannot
  // mutate a previously finished root.
  let buildParents: TransientMap<TRowId, PretableGroupId> | undefined;
  const context: FinishContext<TRow, TRowId, TColumns> = {
    queryPlan,
    levelCount,
    aggregateFilteredRows,
    reusable: reusable?.groups ?? state.groups,
    operation,
    instrumentation,
  };
  return {
    insert(record) {
      mutatePath(
        state,
        record,
        "insert",
        context,
        filterVerdict(queryPlan, record as never),
        (buildParents ??= state.rowParents.asTransient()),
      );
    },
    finish() {
      if (buildParents) {
        state.rowParents = buildParents.freeze();
        buildParents = undefined;
      }
      // Apply retained overrides only after all groups have been materialized.
      let root = rootFromState(state, context);
      for (const [groupId, expanded] of overrides.entries()) {
        if (root.groups.has(groupId))
          root = setGroupOverride(root, groupId, expanded, operation);
      }
      return root;
    },
  };
}

/**
 * Update scalar totals once per group path. Only changes in filter membership
 * touch leaf order. Parent mappings, allCount and expansion overrides survive
 * even when a group loses its last visible row.
 */
export function updateScalarGroups<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  previous: GroupIndexRoot<TRow, TRowId, TColumns>,
  before: readonly RowRecord<TRow, TRowId, TColumns>[],
  after: readonly RowRecord<TRow, TRowId, TColumns>[],
  batch:
    | {
        kind: "stable";
        operation: "set-rows" | "apply-transaction";
        passes: (row: RowRecord<TRow, TRowId, TColumns>) => boolean;
      }
    | {
        kind: "membership";
        operation: "apply-transaction";
        previousMembership: readonly boolean[];
        passes: (row: RowRecord<TRow, TRowId, TColumns>) => boolean;
      }
    | { kind: "exits"; operation: "set-rows" | "apply-transaction" },
  instrumentation = groupIndexInstrumentation.get(previous),
): GroupIndexRoot<TRow, TRowId, TColumns> {
  type Group = GroupNode<TRow, TRowId, TColumns>;
  type Draft = {
    group: Group;
    rowId: TRowId;
    aggregateRoots: AggregateRoots;
    childrenByKey: Group["childrenByKey"];
    children: Group["children"];
    filteredCount: number;
    membershipChanged: boolean;
    leaves?: ReturnType<Group["leaves"]["asTransient"]>;
  };
  const levels = Array.from(
    { length: previous.levelCount },
    () => new Map<PretableGroupId, Draft>(),
  );
  const context: FinishContext<TRow, TRowId, TColumns> = {
    queryPlan: previous.queryPlan,
    levelCount: previous.levelCount,
    aggregateFilteredRows: previous.aggregateFilteredRows,
    reusable: previous.groups,
    operation: batch.operation,
    instrumentation,
  };

  for (let i = 0; i < after.length; i++) {
    const record = after[i]!;
    const pass = batch.kind !== "exits" && batch.passes(record);
    const wasMember =
      batch.kind === "membership"
        ? batch.previousMembership[i]!
        : batch.kind === "exits" || pass;
    if (!wasMember && !pass && !previous.aggregateFilteredRows) continue;
    let id = previous.rowParents.get(record.rowId);
    for (let depth = levels.length - 1; depth >= 0; depth--) {
      const level = levels[depth]!;
      let draft = level.get(id!);
      if (!draft) {
        const group = previous.groups.get(id!)!;
        draft = {
          group,
          filteredCount: group.filteredCount,
          membershipChanged: false,
          rowId: record.rowId,
          aggregateRoots: group.aggregateRoots,
          childrenByKey: instrumentPersistentMap(
            group.childrenByKey,
            instrumentation,
          ),
          children: instrumentMeasuredGroupTree(
            group.children,
            instrumentation,
          ),
        };
        level.set(group.groupId, draft);
      }
      if (pass !== wasMember) {
        // Opposite transitions can cancel in a parent count while changing
        // the number of visible child groups beneath it.
        draft.membershipChanged = true;
        draft.filteredCount += pass ? 1 : -1;
        if (depth === levels.length - 1) {
          draft.leaves ??= instrumentOrderStatisticTree(
            draft.group.leaves,
            instrumentation,
          ).asTransient();
          if (pass)
            draft.leaves.insertOrReplace(
              orderedRowEntry(previous.queryPlan, record),
            );
          else draft.leaves.remove(record.rowId);
        }
      }
      const removed = updateAggregateRoots(
        draft.aggregateRoots,
        previous.queryPlan,
        before[i]!,
        "remove",
        wasMember,
        previous.aggregateFilteredRows,
        context.operation,
        instrumentation,
      );
      draft.aggregateRoots = updateAggregateRoots(
        removed,
        previous.queryPlan,
        record,
        "insert",
        pass,
        previous.aggregateFilteredRows,
        context.operation,
        instrumentation,
      );
      id = draft.group.parentGroupId;
    }
  }
  if (!levels[0]?.size) return previous;
  const state: MutationState<TRow, TRowId, TColumns> = {
    rootsByKey: instrumentPersistentMap(previous.rootsByKey, instrumentation),
    roots: instrumentMeasuredGroupTree(previous.roots, instrumentation),
    groups: instrumentPersistentMap(previous.groups, instrumentation),
    rowParents: previous.rowParents,
  };
  // Finish each touched ancestor once, after installing all its children.
  // Even unchanged public totals can hide new accumulator or child state.
  for (let depth = levels.length - 1; depth >= 0; depth--) {
    for (const {
      group,
      children,
      childrenByKey,
      aggregateRoots,
      filteredCount,
      membershipChanged,
      leaves,
      rowId,
    } of levels[depth]!.values()) {
      const next = finishNode(
        {
          ...group,
          children,
          childrenByKey,
          aggregateRoots,
          filteredCount,
          leaves: leaves?.freeze() ?? group.leaves,
        },
        context,
        rowId,
        membershipChanged ? undefined : group.counts,
      );
      state.groups = state.groups.set(group.groupId, next);
      const updateMeasured = (tree: Group["children"]) => {
        if (!filteredCount) return tree.remove(group.groupId);
        return membershipChanged
          ? tree.insertOrReplace(next)
          : tree.replaceAggregates(next);
      };
      if (group.parentGroupId === undefined) {
        state.rootsByKey = state.rootsByKey.set(group.key, next);
        state.roots = updateMeasured(state.roots);
      } else {
        const parent = levels[depth - 1]!.get(group.parentGroupId)!;
        parent.childrenByKey = parent.childrenByKey.set(group.key, next);
        parent.children = updateMeasured(parent.children);
      }
    }
  }
  return rootFromState(state, context);
}

export function updateGroupIndex<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  previous: GroupIndexRoot<TRow, TRowId, TColumns>,
  removals: readonly RowRecord<TRow, TRowId, TColumns>[],
  insertions: readonly RowRecord<TRow, TRowId, TColumns>[],
  overrides?: PersistentMap<PretableGroupId, boolean>,
  operation: PretableRowModelOperation = "apply-transaction",
  instrumentation = groupIndexInstrumentation.get(previous),
): GroupIndexRoot<TRow, TRowId, TColumns> {
  const state: MutationState<TRow, TRowId, TColumns> = {
    rootsByKey: instrumentPersistentMap(previous.rootsByKey, instrumentation),
    roots: instrumentMeasuredGroupTree(previous.roots, instrumentation),
    groups: instrumentPersistentMap(previous.groups, instrumentation),
    rowParents: instrumentPersistentMap(previous.rowParents, instrumentation),
  };
  const context: FinishContext<TRow, TRowId, TColumns> = {
    queryPlan: previous.queryPlan,
    levelCount: previous.levelCount,
    aggregateFilteredRows: previous.aggregateFilteredRows,
    reusable: previous.groups,
    operation,
    instrumentation,
  };
  // A removal must unwind the verdict the row was counted under, which is
  // exactly its membership in the PREVIOUS index — read before any mutation
  // touches `state`.
  //
  // An insertion's verdict comes from the index's OWN plan, the same authority
  // this function already trusts for leaf order (`orderedRowEntry` resolves
  // keys from that plan's store) and for its comparators. That binds the
  // verdict to the same standing precondition as the rest: records handed to
  // an existing index must be coherent with the plan the index was built
  // under. A same-reference mutation breaks that precondition for every
  // derived value, not just this one, and its caller answers by rebuilding
  // the index outright under the fresh plan.
  for (const record of removals) {
    mutatePath(
      state,
      record,
      "remove",
      context,
      rowPassesFilterInGroupIndex(previous, record.rowId),
    );
  }
  for (const record of insertions) {
    mutatePath(
      state,
      record,
      "insert",
      context,
      filterVerdict(previous.queryPlan, record as never),
    );
  }
  let root = rootFromState(state, context);
  if (overrides !== undefined) {
    for (const [groupId, expanded] of overrides.entries()) {
      const group = root.groups.get(groupId);
      if (group !== undefined && group.override !== expanded) {
        root = setGroupOverride(root, groupId, expanded, operation);
      }
    }
  }
  return root;
}

export function setGroupOverride<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  root: GroupIndexRoot<TRow, TRowId, TColumns>,
  groupId: PretableGroupId,
  override: boolean | undefined,
  operation: PretableRowModelOperation = "set-group-expanded",
): GroupIndexRoot<TRow, TRowId, TColumns> {
  const target = root.groups.get(groupId);
  if (target === undefined || target.override === override) return root;
  const context: FinishContext<TRow, TRowId, TColumns> = {
    queryPlan: root.queryPlan,
    levelCount: root.levelCount,
    aggregateFilteredRows: root.aggregateFilteredRows,
    reusable: root.groups,
    operation,
    instrumentation: groupIndexInstrumentation.get(root),
  };
  let groups = instrumentPersistentMap(root.groups, context.instrumentation);
  const representativeRowId = (
    node: GroupNode<TRow, TRowId, TColumns>,
  ): TRowId | undefined => {
    const child = node.childrenByKey.entries().next().value?.[1];
    if (child !== undefined) return representativeRowId(child);
    // C1 (#500 cycle 2): only the selected population root exists, so read
    // whichever one holds trees. Builtin-scalar-only groups yield undefined
    // — the sole consumer is custom-finalizer error context, and customs
    // always ride a tree with a firstId.
    for (const roots of [
      node.aggregateRoots.all,
      node.aggregateRoots.filtered,
    ]) {
      for (const tree of roots.values()) {
        const rowId = tree.firstId();
        if (rowId !== undefined) return rowId as TRowId;
      }
    }
    return undefined;
  };
  const replace = (
    depth: number,
    node: GroupNode<TRow, TRowId, TColumns>,
  ): GroupNode<TRow, TRowId, TColumns> => {
    let childrenByKey = instrumentPersistentMap(
      node.childrenByKey,
      context.instrumentation,
    );
    let children = instrumentMeasuredGroupTree(
      node.children,
      context.instrumentation,
    );
    if (depth < target.depth) {
      const key = target.pathKeys[depth + 1]!;
      const oldChild = childrenByKey.get(key)!;
      const nextChild = replace(depth + 1, oldChild);
      childrenByKey = childrenByKey.set(key, nextChild);
      if (oldChild.filteredCount)
        children = children.remove(oldChild.groupId).insertOrReplace(nextChild);
    }
    const next = finishNode(
      {
        ...node,
        override: depth === target.depth ? override : node.override,
        childrenByKey,
        children,
      },
      context,
      // Expansion does not change aggregate roots. If a custom lazy finalizer
      // is nevertheless invoked, use the first ordered descendant as the
      // deterministic representative for complete error context.
      representativeRowId(node),
    );
    groups = groups.set(next.groupId, next);
    return next;
  };
  const rootKey = target.pathKeys[0]!;
  const oldTop = root.rootsByKey.get(rootKey)!;
  const nextTop = replace(0, oldTop);
  let roots = instrumentMeasuredGroupTree(root.roots, context.instrumentation);
  if (oldTop.filteredCount) roots = roots.remove(oldTop.groupId);
  if (nextTop.filteredCount) roots = roots.insertOrReplace(nextTop);
  const nextRoot = Object.freeze({
    ...root,
    rootsByKey: instrumentPersistentMap(
      root.rootsByKey,
      context.instrumentation,
    ).set(rootKey, nextTop),
    roots,
    groups,
    counts: roots.measure,
  });
  if (context.instrumentation !== undefined)
    groupIndexInstrumentation.set(nextRoot, context.instrumentation);
  return nextRoot;
}

function publicGroup<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  node: GroupNode<TRow, TRowId, TColumns>,
  policy: PretableExpansionDefault,
): PretableGroupRow<TColumns> {
  return effectiveExpanded(node, policy)
    ? node.publicExpanded
    : node.publicCollapsed;
}

function publicData<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  record: RowRecord<TRow, TRowId, TColumns>,
  depth: number,
): PretableDataRow<TRow, TRowId> {
  if (record.publicRow.depth === depth) return record.publicRow;
  let byDepth = groupedPublicData.get(record) as
    Map<number, PretableDataRow<TRow, TRowId>> | undefined;
  const cached = byDepth?.get(depth);
  if (cached !== undefined) return cached;
  const created = Object.freeze({ ...record.publicRow, depth });
  if (byDepth === undefined) {
    byDepth = new Map();
    groupedPublicData.set(
      record,
      byDepth as Map<number, PretableDataRow<object, PretableRowId>>,
    );
  }
  byDepth.set(depth, created);
  return created;
}

const groupedPublicData = new WeakMap<
  object,
  Map<number, PretableDataRow<object, PretableRowId>>
>();

export function visibleCount<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  root: GroupIndexRoot<TRow, TRowId, TColumns>,
  policy: PretableExpansionDefault,
): number {
  return countForPolicy(root.counts, policy);
}

function visibleAtNode<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  node: GroupNode<TRow, TRowId, TColumns>,
  policy: PretableExpansionDefault,
  offset: number,
): PretableVisibleRow<TRow, TRowId, TColumns> | undefined {
  if (offset === 0) return publicGroup(node, policy);
  if (!effectiveExpanded(node, policy)) return undefined;
  const descendantOffset = offset - 1;
  if (node.children.size > 0) {
    const selected = node.children.select(descendantOffset, policy);
    return selected === undefined
      ? undefined
      : visibleAtNode(selected.entry, policy, selected.offset);
  }
  const entry = node.leaves.entryAt(descendantOffset);
  return entry === undefined
    ? undefined
    : publicData(entry.record, node.depth + 1);
}

export function visibleAt<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  root: GroupIndexRoot<TRow, TRowId, TColumns>,
  policy: PretableExpansionDefault,
  index: number,
): PretableVisibleRow<TRow, TRowId, TColumns> | undefined {
  const selected = root.roots.select(index, policy);
  return selected === undefined
    ? undefined
    : visibleAtNode(selected.entry, policy, selected.offset);
}

export function visibleRange<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  root: GroupIndexRoot<TRow, TRowId, TColumns>,
  policy: PretableExpansionDefault,
  start: number,
  end: number,
  resolveRecord: (
    record: RowRecord<TRow, TRowId, TColumns>,
  ) => RowRecord<TRow, TRowId, TColumns> = (record) => record,
): readonly PretableVisibleRow<TRow, TRowId, TColumns>[] {
  const size = visibleCount(root, policy);
  const from = Math.max(
    0,
    Math.min(size, Math.trunc(Number.isNaN(start) ? 0 : start)),
  );
  const to = Math.max(
    0,
    Math.min(size, Math.trunc(Number.isNaN(end) ? 0 : end)),
  );
  const diagnostics: MutableVisibleRangeDiagnostics = {
    measuredNodeVisits: 0,
  };
  const result: PretableVisibleRow<TRow, TRowId, TColumns>[] = [];
  const appendNodeRange = (
    node: GroupNode<TRow, TRowId, TColumns>,
    nodeStart: number,
    nodeEnd: number,
  ): void => {
    if (nodeStart >= nodeEnd) return;
    if (nodeStart === 0) result.push(publicGroup(node, policy));
    if (!effectiveExpanded(node, policy) || nodeEnd <= 1) return;
    const descendantsStart = Math.max(0, nodeStart - 1);
    const descendantsEnd = nodeEnd - 1;
    if (node.children.size > 0) {
      node.children.visitRange(
        descendantsStart,
        descendantsEnd,
        policy,
        appendNodeRange,
        diagnostics,
      );
      return;
    }
    for (const entry of node.leaves.range(descendantsStart, descendantsEnd)) {
      result.push(publicData(resolveRecord(entry.record), node.depth + 1));
    }
  };
  if (from < to) {
    root.roots.visitRange(from, to, policy, appendNodeRange, diagnostics);
  }
  const frozen = Object.freeze(result);
  visibleRangeDiagnostics.set(
    frozen,
    Object.freeze({ measuredNodeVisits: diagnostics.measuredNodeVisits }),
  );
  return frozen;
}

export function isExpanded<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  root: GroupIndexRoot<TRow, TRowId, TColumns>,
  groupId: PretableGroupId,
  policy: PretableExpansionDefault,
): boolean {
  const node = root.groups.get(groupId);
  return node === undefined ? false : effectiveExpanded(node, policy);
}

export function visibleIndexOf<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  root: GroupIndexRoot<TRow, TRowId, TColumns>,
  policy: PretableExpansionDefault,
  ref: PretableVisibleRowRef<TRowId>,
): number {
  const targetId =
    ref.kind === "data" ? root.rowParents.get(ref.rowId) : ref.groupId;
  if (targetId === undefined) return -1;
  const target = root.groups.get(targetId);
  if (target === undefined || target.filteredCount === 0) return -1;
  const chain: GroupNode<TRow, TRowId, TColumns>[] = [];
  let cursor: GroupNode<TRow, TRowId, TColumns> | undefined = target;
  while (cursor !== undefined) {
    chain.push(cursor);
    cursor =
      cursor.parentGroupId === undefined
        ? undefined
        : root.groups.get(cursor.parentGroupId);
  }
  chain.reverse();
  let index = root.roots.measureBefore(chain[0]!.groupId, policy);
  if (index === undefined) return -1;
  for (let depth = 1; depth < chain.length; depth += 1) {
    const parent = chain[depth - 1]!;
    if (!effectiveExpanded(parent, policy)) return -1;
    const before = parent.children.measureBefore(chain[depth]!.groupId, policy);
    if (before === undefined) return -1;
    index += 1 + before;
  }
  if (ref.kind === "group") return index;
  if (!effectiveExpanded(target, policy)) return -1;
  const rank = target.leaves.rankOf(ref.rowId);
  return rank === undefined ? -1 : index + 1 + rank;
}

function dataAtNode<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  node: GroupNode<TRow, TRowId, TColumns>,
  policy: PretableExpansionDefault,
  index: number,
  resolveRecord: (
    record: RowRecord<TRow, TRowId, TColumns>,
  ) => RowRecord<TRow, TRowId, TColumns>,
): PretableDataRow<TRow, TRowId> | undefined {
  if (!effectiveExpanded(node, policy)) return undefined;
  if (node.children.size > 0) {
    const selected = node.children.selectData(index, policy);
    return selected === undefined
      ? undefined
      : dataAtNode(selected.entry, policy, selected.offset, resolveRecord);
  }
  const entry = node.leaves.entryAt(index);
  return entry === undefined
    ? undefined
    : publicData(resolveRecord(entry.record), node.depth + 1);
}

export function visibleDataCount<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  root: GroupIndexRoot<TRow, TRowId, TColumns>,
  policy: PretableExpansionDefault,
): number {
  return dataCountForPolicy(root.counts, policy);
}

export function dataAt<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  root: GroupIndexRoot<TRow, TRowId, TColumns>,
  policy: PretableExpansionDefault,
  index: number,
  resolveRecord: (
    record: RowRecord<TRow, TRowId, TColumns>,
  ) => RowRecord<TRow, TRowId, TColumns> = (record) => record,
): PretableDataRow<TRow, TRowId> | undefined {
  const selected = root.roots.selectData(index, policy);
  return selected === undefined
    ? undefined
    : dataAtNode(selected.entry, policy, selected.offset, resolveRecord);
}

/** Returns the visible data rank of a data ref, or the count before a group ref. */
export function dataRankAtRef<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  root: GroupIndexRoot<TRow, TRowId, TColumns>,
  policy: PretableExpansionDefault,
  ref: PretableVisibleRowRef<TRowId>,
): number | undefined {
  const targetId =
    ref.kind === "data" ? root.rowParents.get(ref.rowId) : ref.groupId;
  if (targetId === undefined) return undefined;
  const target = root.groups.get(targetId);
  if (target === undefined || target.filteredCount === 0) return undefined;
  const chain: GroupNode<TRow, TRowId, TColumns>[] = [];
  let cursor: GroupNode<TRow, TRowId, TColumns> | undefined = target;
  while (cursor !== undefined) {
    chain.push(cursor);
    cursor =
      cursor.parentGroupId === undefined
        ? undefined
        : root.groups.get(cursor.parentGroupId);
  }
  chain.reverse();
  let rank = root.roots.dataBefore(chain[0]!.groupId, policy);
  if (rank === undefined) return undefined;
  for (let depth = 1; depth < chain.length; depth += 1) {
    const parent = chain[depth - 1]!;
    if (!effectiveExpanded(parent, policy)) return undefined;
    const before = parent.children.dataBefore(chain[depth]!.groupId, policy);
    if (before === undefined) return undefined;
    rank += before;
  }
  if (ref.kind === "group") return rank;
  if (!effectiveExpanded(target, policy)) return undefined;
  const leafRank = target.leaves.rankOf(ref.rowId);
  return leafRank === undefined ? undefined : rank + leafRank;
}

export function parentGroup<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  root: GroupIndexRoot<TRow, TRowId, TColumns>,
  ref: PretableVisibleRowRef<TRowId>,
  policy: PretableExpansionDefault,
): PretableGroupRow<TColumns> | undefined {
  const parentId =
    ref.kind === "data"
      ? root.rowParents.get(ref.rowId)
      : root.groups.get(ref.groupId)?.parentGroupId;
  const node = parentId === undefined ? undefined : root.groups.get(parentId);
  return node === undefined ? undefined : publicGroup(node, policy);
}

export function nearestVisible<
  TRow extends object,
  TRowId extends PretableRowId,
  TColumns,
>(
  root: GroupIndexRoot<TRow, TRowId, TColumns>,
  ref: PretableVisibleRowRef<TRowId>,
  policy: PretableExpansionDefault,
): PretableVisibleRowRef<TRowId> | undefined {
  if (visibleIndexOf(root, policy, ref) >= 0) return Object.freeze({ ...ref });
  let groupId =
    ref.kind === "data" ? root.rowParents.get(ref.rowId) : ref.groupId;
  while (groupId !== undefined) {
    const groupRef = Object.freeze({ kind: "group" as const, groupId });
    if (visibleIndexOf(root, policy, groupRef) >= 0) return groupRef;
    groupId = root.groups.get(groupId)?.parentGroupId;
  }
  return undefined;
}
