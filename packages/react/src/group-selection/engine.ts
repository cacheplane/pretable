import {
  createPersistentMap,
  type PersistentMap,
  type PretableGroupId,
  type PretableRowId,
  type PretableRowModelSnapshot,
} from "@pretable-internal/row-model";

import {
  allows,
  COUNT_BYTES,
  decide,
  evaluate,
  localChanges,
  SMALL_BRANCH,
  type Decisions,
  type EligibilityRule,
  type Source,
} from "./eligibility";

type Report<Id extends PretableRowId> = Pick<
  PretableRowModelSnapshot<object, Id, never>,
  "ɵgroupSelection"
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
  | {
      readonly kind: "report";
      readonly snapshot: Report<Id>;
      /** Supplied when initializing a new grant. */
      readonly eligibility?: EligibilityRule<Id>;
      /** Intervening saved reports superseded before reconciliation finished. */
      readonly through?: readonly Report<Id>[];
    };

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
const VALUE_BYTES = 2048;

interface Page {
  readonly bits: Uint32Array;
  size: number;
}

interface State<Id extends PretableRowId> {
  readonly source: Source<Id>;
  readonly decisions?: Decisions<Id>;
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

function empty<Id extends PretableRowId>(
  source: Source<Id>,
  decisions?: Decisions<Id>,
): State<Id> {
  return {
    source,
    decisions,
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
    this.retainedBytes =
      bytes(state.pages.length, state.allocated, state.counts.size) +
      (state.decisions?.bytes ?? 0);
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

  get eligible() {
    return this.#state.decisions?.eligible ?? this.total;
  }
  isEligible(id: Id) {
    const { source, decisions } = this.#state;
    const slot = source.slotOf(id);
    return slot !== undefined && (!decisions || allows(decisions.bits, slot));
  }
  reason(id: Id) {
    const { source, decisions } = this.#state;
    if (!decisions) return;
    const slot = source.slotOf(id);
    if (slot === undefined || allows(decisions.bits, slot)) return;
    const reason = evaluate(decisions.rule, source.recordAt(slot)!);
    return reason === true ? undefined : reason;
  }

  group(groupId: PretableGroupId) {
    const { source, counts, pages, matching, decisions } = this.#state;
    const total = source.total(groupId);
    // Tiny groups are bounded reads. A report with one heading per record
    // therefore does not need a million persistent counters.
    let checked = counts.get(groupId) ?? 0;
    let eligible = decisions?.counts.get(groupId) ?? 0;
    if ((matching || decisions) && total && total <= SMALL_BRANCH) {
      for (const slot of source.matchingSlots(groupId)) {
        if (hasSlot(pages, slot)) checked++;
        if (decisions && allows(decisions.bits, slot)) eligible++;
      }
    }
    if (decisions) return { checked, total, eligible };
    // Keep the exact enumerable shape for consumers of unrestricted checks.
    return Object.defineProperty({ checked, total }, "eligible", {
      value: total,
    }) as {
      checked: number;
      total: number;
      eligible: number;
    };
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
      // Include the bounded changed-slot list and intermediate report handles.
      transientBytes:
        32768 +
        4096 * source.depth +
        (action.kind === "report" && (action.eligibility || previous.decisions)
          ? 4096 + 8 * (action.through?.length ?? 0)
          : 0),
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

function skippedSave<Id extends PretableRowId>(
  before: Source<Id>,
  after: Source<Id>,
) {
  return (
    before.model === after.model &&
    after.savedRevision > before.savedRevision + 1
  );
}

function* prepare<Id extends PretableRowId>(
  current: CheckedRows<Id>,
  previous: State<Id>,
  source: Source<Id>,
  action: CheckAction<Id>,
  reserve: (next: number) => void,
): Generator<void | "rule", CheckedRows<Id>> {
  if (
    action.kind === "report" &&
    !action.through?.length &&
    (!action.eligibility || previous.decisions) &&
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
  let decisions = previous.decisions;
  let changes: number[] | undefined;
  const through = action.kind === "report" ? action.through : undefined;
  const length = Math.ceil(source.capacity / PAGE_SLOTS);
  if (action.kind === "report" && (decisions || action.eligibility)) {
    reserve(current.retainedBytes);
    if (decisions && !through?.length)
      changes = yield* localChanges(previous.source, source);
    const retained = changes
      ? bytes(length, previous.allocated, previous.counts.size)
      : bytes(length, 0, 0);
    decisions = yield* decide(
      decisions?.rule ?? action.eligibility!,
      source,
      previous.source,
      decisions,
      changes,
      (next) => reserve(retained + next),
    );
  }
  const reset =
    (action.kind === "report" && !changes) ||
    action.kind === "replace" ||
    action.kind === "clear";
  const base = reset ? empty(source, decisions) : previous;
  let { size, matching, collapsed, allocated } = base;
  const charge = (groups: number) =>
    reserve(bytes(length, allocated, groups) + (decisions?.bytes ?? 0));
  charge(base.counts.size);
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
      allocated++;
      charge(counts.size);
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

  function adjust(
    path: readonly PretableGroupId[],
    delta: number,
    report = source,
  ) {
    if (!delta) return;
    matching += delta;
    if (!path.every(report.expanded)) collapsed += delta;
    for (const id of path) {
      if (source.total(id) <= SMALL_BRANCH) continue;
      const old = counts.get(id) ?? 0;
      if (!old) charge(counts.size + 1);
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
      if (checked === undefined) delta += Number(hasSlot(pages, slot));
      else if (!decisions || allows(decisions.bits, slot))
        delta += write(slot, checked);
      if (++units % 32 === 0) yield;
    }
    adjust(path, delta);
  }

  if (changes && decisions) {
    const old = previous.source;
    for (const slot of changes) {
      if (hasSlot(pages, slot)) {
        if (old.matches(slot)) adjust(old.ancestors(slot), -1, old);
        const id = old.idAt(slot)!;
        if (
          !allows(decisions.bits, slot) ||
          source.slotOf(id) !== slot ||
          (source.joinedRevision(id) ?? 0) > old.revision
        )
          write(slot, false);
        else if (source.matches(slot)) adjust(source.ancestors(slot), 1);
      }
      yield;
    }
  } else if (action.kind === "matching") {
    const { groupId } = action;
    const { checked, eligible } =
      groupId === undefined
        ? { checked: matching, eligible: current.eligible }
        : current.group(groupId);
    if (!eligible) return current;
    const remove = eligible > 0 && checked === eligible;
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
      let admitted =
        slot !== undefined &&
        !replaced &&
        (!decisions || allows(decisions.bits, slot));
      if (
        admitted &&
        decisions &&
        action.kind === "report" &&
        (through?.length || skippedSave(previous.source, source))
      ) {
        // Cancellation may have interrupted a hold followed by Undo. Inspect
        // observed intermediate states. Across missing saves, only unchanged
        // records have proof of continuity.
        let prior = previous.source;
        let record = prior.recordAt(prior.slotOf(id)!)!;
        const latest = source.recordAt(slot!)!;
        for (const report of through ?? []) {
          const interim = requireSource(report);
          const at = interim.slotOf(id);
          const next = at === undefined ? undefined : interim.recordAt(at);
          if (!next || (record !== next && skippedSave(prior, interim))) {
            admitted = false;
            break;
          }
          if (record !== next && next !== latest) {
            admitted = evaluate(decisions.rule, next) === true;
            yield "rule";
            if (!admitted) break;
          } else if (++units % 16 === 0) yield;
          record = next;
          prior = interim;
        }
        if (record !== latest && skippedSave(prior, source)) admitted = false;
      }
      if (slot !== undefined && admitted) {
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
    decisions,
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
  iterator: Generator<void | "rule", CheckedRows<Id>>,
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
        // Keep the old 256-chunk ceiling for ordinary work. Rule calls
        // check the deadline individually without forcing a timer every 256
        // records. The work cap also bounds turns when the clock is frozen.
        let remaining = 256 * 32;
        while (remaining > 0) {
          const next = work.next();
          if (!work) throw new Error("Selection preparation cancelled.");
          if (next.done) {
            work = undefined;
            return next.value;
          }
          remaining -= next.value === "rule" ? 1 : 32;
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
