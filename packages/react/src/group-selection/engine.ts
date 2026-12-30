import {
  createPersistentMap,
  type PersistentMap,
  type PretableGroupId,
  type PretableRowId,
  type PretableRowModelSnapshot,
} from "@pretable-internal/row-model";

type Report<Id extends PretableRowId> = Pick<
  PretableRowModelSnapshot<object, Id, never>,
  "ɵgroupSelection"
>;
type Source<Id extends PretableRowId> = NonNullable<
  Report<Id>["ɵgroupSelection"]
>;

export type CheckAction<Id extends PretableRowId> =
  | { readonly kind: "matching"; readonly groupId?: PretableGroupId }
  | { readonly kind: "leaf"; readonly rowId: Id }
  | { readonly kind: "add"; readonly ids: Iterable<Id> }
  | {
      readonly kind: "replace";
      readonly ids: Iterable<Id>;
      readonly excludedIds?: Iterable<Id>;
    }
  | { readonly kind: "clear" }
  | { readonly kind: "report"; readonly snapshot: Report<Id> };

export interface CheckPreparation<Id extends PretableRowId> {
  /** One cooperative turn. Only a completed, immutable result is returned. */
  step(): CheckedRows<Id> | undefined;
  cancel(): void;
  readonly peakBytes: number;
  readonly transientBytes: number;
}

interface Limits {
  readonly storageBytes?: number;
  readonly transientBytes?: number;
}

const PAGE_SLOTS = 4096;
const WORDS = PAGE_SLOTS / 32;
const MIB = 1024 * 1024;
// Conservative allowances include typed array headers, page wrappers, trie
// nodes, references and iterator stacks. Source indexes already belong to the
// model. Charge shared pages and counts to both old and proposed values.
const PAGE_BYTES = WORDS * 4 + 256;
const COUNT_BYTES = 384;
const VALUE_BYTES = 2048;
const SMALL_BRANCH = 512;

interface Page {
  readonly bits: Uint32Array;
  size: number;
}

interface State<Id extends PretableRowId> {
  readonly source: Source<Id>;
  readonly pages: readonly (Page | undefined)[];
  readonly allocated: number;
  readonly counts: PersistentMap<PretableGroupId, number>;
  readonly size: number;
  readonly matching: number;
  readonly collapsed: number;
}

function requireSource<Id extends PretableRowId>(report: Report<Id>) {
  if (!report.ɵgroupSelection)
    throw new Error("Group selection requires a complete local report.");
  return report.ɵgroupSelection;
}

function empty<Id extends PretableRowId>(source: Source<Id>): State<Id> {
  return {
    source,
    pages: [],
    allocated: 0,
    counts: createPersistentMap<PretableGroupId, number>(),
    size: 0,
    matching: 0,
    collapsed: 0,
  };
}

function hasSlot(pages: State<PretableRowId>["pages"], slot: number) {
  const page = pages[Math.floor(slot / PAGE_SLOTS)];
  return (
    !!page && !!(page.bits[(slot % PAGE_SLOTS) >>> 5]! & (1 << (slot & 31)))
  );
}

function* selectedSlots(pages: State<PretableRowId>["pages"]) {
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    if (!page) continue;
    for (let j = 0; j < WORDS; j++) {
      let word = page.bits[j]!;
      while (word) {
        const bit = 31 - Math.clz32(word & -word);
        yield i * PAGE_SLOTS + j * 32 + bit;
        word &= word - 1;
      }
    }
  }
}
class CheckedIds<Id extends PretableRowId> implements ReadonlySet<Id> {
  readonly #state: State<Id>;
  constructor(state: State<Id>) {
    this.#state = state;
    Object.freeze(this);
  }
  get size() {
    return this.#state.size;
  }
  has(id: Id) {
    const slot = this.#state.source.slotOf(id);
    return slot !== undefined && hasSlot(this.#state.pages, slot);
  }
  *values(): SetIterator<Id> {
    const { source, pages } = this.#state;
    for (const slot of selectedSlots(pages)) yield source.idAt(slot)!;
  }
  keys() {
    return this.values();
  }
  [Symbol.iterator]() {
    return this.values();
  }
  *entries(): SetIterator<[Id, Id]> {
    for (const id of this) yield [id, id];
  }
  forEach(
    callback: (value: Id, key: Id, set: ReadonlySet<Id>) => void,
    thisArg?: unknown,
  ) {
    for (const id of this) callback.call(thisArg, id, id, this);
  }
}

function bytes(tableLength: number, allocated: number, counts: number) {
  return (
    VALUE_BYTES +
    tableLength * 8 +
    allocated * PAGE_BYTES +
    counts * COUNT_BYTES
  );
}

export class CheckedRows<Id extends PretableRowId> {
  readonly #state: State<Id>;
  readonly ids: ReadonlySet<Id>;
  readonly retainedBytes: number;

  constructor(state: State<Id>) {
    this.#state = state;
    this.ids = new CheckedIds(state);
    this.retainedBytes = bytes(
      state.pages.length,
      state.allocated,
      state.counts.size,
    );
    Object.freeze(this);
  }

  get matching() {
    return this.#state.matching;
  }
  get collapsed() {
    return this.#state.collapsed;
  }
  get total() {
    return this.#state.source.total();
  }

  group(groupId: PretableGroupId) {
    const { source, counts, pages, matching } = this.#state;
    const total = source.total(groupId);
    // Tiny groups are bounded reads. A report with one heading per record
    // therefore does not need a million persistent counters.
    let checked = counts.get(groupId) ?? 0;
    if (matching && total && total <= SMALL_BRANCH) {
      for (const slot of source.matchingSlots(groupId)) {
        if (hasSlot(pages, slot)) checked++;
      }
    }
    return { checked, total };
  }

  static prepare<Id extends PretableRowId>(
    current: CheckedRows<Id>,
    action: CheckAction<Id>,
    limits?: Limits,
  ): CheckPreparation<Id> {
    const previous = current.#state;
    const source =
      action.kind === "report"
        ? requireSource(action.snapshot)
        : previous.source;
    const budget = {
      peakBytes: current.retainedBytes,
      transientBytes: 32768 + 4096 * source.depth,
    };
    const storage = Math.min(
      limits?.storageBytes ?? Infinity,
      8 * MIB * Math.max(1, Math.ceil(source.capacity / 1_000_000)),
    );
    const transient = Math.min(limits?.transientBytes ?? Infinity, MIB);
    const reserve = (next: number) => {
      const peak = current.retainedBytes + next + budget.transientBytes;
      // A completed value must still fit alongside its own successor.
      // Otherwise even a disclosure or removal could be unable to proceed.
      const required =
        2 * Math.max(current.retainedBytes, next) + budget.transientBytes;
      if (required > storage || budget.transientBytes > transient)
        throw new Error(
          "Selection exceeds the memory limit. Narrow the filter and try again.",
        );
      budget.peakBytes = Math.max(budget.peakBytes, peak);
    };
    return schedule(
      prepare(current, previous, source, action, reserve),
      budget,
    );
  }
}

export function createCheckedRows<Id extends PretableRowId>(
  report: Report<Id>,
) {
  return new CheckedRows(empty(requireSource(report)));
}
export const prepareChecks = CheckedRows.prepare;

function* prepare<Id extends PretableRowId>(
  current: CheckedRows<Id>,
  previous: State<Id>,
  source: Source<Id>,
  action: CheckAction<Id>,
  reserve: (next: number) => void,
): Generator<void, CheckedRows<Id>> {
  if (
    action.kind === "report" &&
    previous.source.identity === source.identity
  ) {
    // Disclosure leaves all bindings and matching counts unchanged. A closed
    // heading hides its entire subtree, so count only its highest closed node.
    reserve(current.retainedBytes);
    let collapsed = 0;
    if (!source.visibleTotal) collapsed = previous.matching;
    else if (previous.matching && source.visibleTotal < source.total()) {
      for (const groupId of source.visibleGroups()) {
        if (!source.expanded(groupId))
          collapsed += current.group(groupId).checked;
        if (collapsed === previous.matching) break;
        yield;
      }
    }
    return new CheckedRows({ ...previous, source, collapsed });
  }
  const reset =
    action.kind === "report" ||
    action.kind === "replace" ||
    action.kind === "clear";
  const base = reset ? empty(source) : previous;
  let { size, matching, collapsed, allocated } = base;
  const length = Math.ceil(source.capacity / PAGE_SLOTS);
  reserve(bytes(length, allocated, base.counts.size));
  if (action.kind === "clear")
    return previous.size ? new CheckedRows(base) : current;
  const counts = base.counts.asTransient();
  const pages = base.pages.slice();
  pages.length = length;

  function write(slot: number, checked: boolean) {
    if (hasSlot(pages, slot) === checked) return 0;
    const index = Math.floor(slot / PAGE_SLOTS);
    let page = pages[index];
    if (!page) {
      reserve(bytes(length, ++allocated, counts.size));
      page = pages[index] = { bits: new Uint32Array(WORDS), size: 0 };
    } else if (page === base.pages[index]) {
      page = pages[index] = { bits: page.bits.slice(), size: page.size };
    }
    const delta = checked ? 1 : -1;
    page.bits[(slot % PAGE_SLOTS) >>> 5]! ^= 1 << (slot & 31);
    size += delta;
    page.size += delta;
    if (!page.size) {
      pages[index] = undefined;
      allocated--;
    }
    return delta;
  }

  function adjust(path: readonly PretableGroupId[], delta: number) {
    if (!delta) return;
    matching += delta;
    if (!path.every(source.expanded)) collapsed += delta;
    for (const id of path) {
      if (source.total(id) <= SMALL_BRANCH) continue;
      const old = counts.get(id) ?? 0;
      if (!old) reserve(bytes(length, allocated, counts.size + 1));
      if (old + delta === 0) counts.delete(id);
      else counts.set(id, old + delta);
    }
  }

  let units = 0;
  function* visitMatches(groupId?: PretableGroupId, checked?: boolean) {
    // Bulk walks already know the ancestor chain. Update it once per
    // innermost group, including ancestors above a targeted subgroup.
    let path: readonly PretableGroupId[] = [];
    let delta = 0;
    const enter = (next: readonly PretableGroupId[]) => {
      adjust(path, delta);
      path = next;
      delta = 0;
    };
    for (const slot of source.matchingSlots(groupId, enter)) {
      delta +=
        checked === undefined
          ? Number(hasSlot(pages, slot))
          : write(slot, checked);
      if (++units % 32 === 0) yield;
    }
    adjust(path, delta);
  }

  if (action.kind === "matching") {
    const { groupId } = action;
    const { checked, total } =
      groupId === undefined
        ? { checked: matching, total: source.total() }
        : current.group(groupId);
    if (!total) return current;
    const remove = total > 0 && checked === total;
    yield* visitMatches(groupId, !remove);
  } else {
    const ids =
      action.kind === "report"
        ? current.ids
        : action.kind === "leaf"
          ? [action.rowId]
          : action.ids;
    let additions = 0;
    for (const id of ids) {
      const slot = source.slotOf(id);
      // The previous report may predate a cancelled refresh. Never transfer
      // a check to a new lifetime of the same ID in this model. A fresh
      // slot lies outside the old domain. Reused slots have a birth marker.
      const replaced =
        action.kind === "report" &&
        source.model === previous.source.model &&
        slot !== undefined &&
        (slot >= previous.source.capacity ||
          (source.joinedRevision(id) ?? 0) > previous.source.revision);
      if (slot !== undefined && !replaced) {
        const delta = write(
          slot,
          action.kind !== "leaf" || !hasSlot(pages, slot),
        );
        if (delta) {
          if (action.kind === "replace" && !hasSlot(previous.pages, slot))
            additions += delta;
          if (!reset && source.matches(slot))
            adjust(source.ancestors(slot), delta);
        }
      }
      if (++units % 32 === 0) yield;
    }
    if (action.kind === "replace" && action.excludedIds) {
      for (const id of action.excludedIds) {
        const slot = source.slotOf(id);
        if (slot !== undefined) {
          const delta = write(slot, false);
          if (delta) {
            if (!hasSlot(previous.pages, slot)) additions += delta;
          }
        }
        if (++units % 32 === 0) yield;
      }
    }
    if (action.kind !== "report" && !additions && previous.size === size)
      return current;
    // Replacements start from empty counts. Walk dense groups in tree order
    // once instead of resolving each checked record's full path by ID.
    if (reset && size) {
      if (source.depth && size * 32 >= source.total()) yield* visitMatches();
      else
        for (const slot of selectedSlots(pages)) {
          if (source.matches(slot)) adjust(source.ancestors(slot), 1);
          if (++units % 32 === 0) yield;
        }
    }
  }
  return new CheckedRows({
    source,
    pages,
    allocated,
    counts: counts.freeze(),
    size,
    matching,
    collapsed,
  });
}

// Drop the generator (including its old report) on completion, error or
// cancellation. The result captures only the new source and immutable pages.
function schedule<Id extends PretableRowId>(
  iterator: Generator<void, CheckedRows<Id>>,
  accounting: { peakBytes: number; transientBytes: number },
): CheckPreparation<Id> {
  let work: typeof iterator | undefined = iterator;
  return {
    get peakBytes() {
      return accounting.peakBytes;
    },
    get transientBytes() {
      return accounting.transientBytes;
    },
    cancel() {
      work = undefined;
    },
    step() {
      if (!work) throw new Error("Selection preparation is no longer active.");
      const deadline = performance.now() + 3;
      try {
        for (let chunk = 0; chunk < 256; chunk++) {
          const next = work.next();
          if (!work) throw new Error("Selection preparation cancelled.");
          if (next.done) {
            work = undefined;
            return next.value;
          }
          if (performance.now() >= deadline) break;
        }
        return undefined;
      } catch (error) {
        work = undefined;
        throw error;
      }
    },
  };
}
