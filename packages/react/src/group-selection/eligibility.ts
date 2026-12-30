import {
  createPersistentMap,
  type PersistentMap,
  type PretableGroupId,
  type PretableRowId,
  type PretableRowModelSnapshot,
} from "@pretable-internal/row-model";

export type Source<Id extends PretableRowId> = NonNullable<
  PretableRowModelSnapshot<object, Id, never>["ɵgroupSelection"]
>;

export type EligibilityRule<Id extends PretableRowId> = (input: {
  readonly row: object;
  readonly rowId: Id;
}) => unknown;

export class EligibilityError extends Error {
  constructor() {
    super("Couldn’t check availability");
  }
}

// Validate at the boundary and retain only a bit. Read the reason again only
// when displaying a blocked leaf. Never surface a host exception or record.
export function evaluate<Id extends PretableRowId>(
  rule: EligibilityRule<Id>,
  record: { readonly row: object; readonly rowId: Id },
): true | string | undefined {
  try {
    const result = rule({ row: record.row, rowId: record.rowId });
    if (result === true) return true;
    if (result === false) return undefined;
    if (result && typeof result === "object" && !Array.isArray(result)) {
      if ("then" in result && typeof result.then === "function") {
        // A rejected async function must not leak its error to the console.
        Promise.resolve(result).catch(() => {});
      } else if ("eligible" in result && result.eligible === false) {
        const reason = "reason" in result ? result.reason : undefined;
        if (reason === undefined) return undefined;
        if (typeof reason === "string") return reason.trim() || undefined;
      }
    }
  } catch {
    // The same safe failure covers exceptions and malformed results.
  }
  throw new EligibilityError();
}

export const SMALL_BRANCH = 512;
export const COUNT_BYTES = 384;

export interface Decisions<Id extends PretableRowId> {
  readonly rule: EligibilityRule<Id>;
  readonly bits: Uint32Array;
  readonly eligible: number;
  readonly counts: PersistentMap<PretableGroupId, number>;
  readonly bytes: number;
}

export function allows(bits: Uint32Array, slot: number) {
  return !!(bits[slot >>> 5]! & (1 << (slot & 31)));
}

// Reordering a retained row recreates the public wrapper with a new source
// index. Reuse its bit, but never the check itself, based on this comparison.
// A detected in-place mutation also replaces the query plan, so a new wrapper
// under a different plan requires evaluation.
function retainedRow<Id extends PretableRowId>(
  before: Source<Id>,
  after: Source<Id>,
  slot: number,
) {
  const old = before.recordAt(slot);
  const next = after.recordAt(slot);
  return (
    old === next ||
    (!!old &&
      !!next &&
      old.row === next.row &&
      Object.is(old.rowId, next.rowId) &&
      before.queryIdentity === after.queryIdentity &&
      (after.joinedRevision(next.rowId) ?? 0) <= before.revision)
  );
}

// Compare only copied model chunks for a local transaction. Keep a small,
// fixed working set. A bulk change or a branch crossing the counter threshold
// uses the ordinary cooperative comparison and recount instead.
export function* localChanges<Id extends PretableRowId>(
  before: Source<Id>,
  after: Source<Id>,
) {
  if (
    before.model !== after.model ||
    before.queryIdentity !== after.queryIdentity ||
    after.revision !== before.revision + 1 ||
    after.capacity < before.capacity
  )
    return;
  const changes: number[] = [];
  for (let start = 0; start < after.capacity; start += after.chunkSize) {
    if (before.chunkIdentity(start) !== after.chunkIdentity(start)) {
      const end = Math.min(start + after.chunkSize, after.capacity);
      for (let slot = start; slot < end; slot++) {
        if (!retainedRow(before, after, slot)) {
          if (changes.length >= 256) return;
          for (const source of [before, after]) {
            if (!source.recordAt(slot)) continue;
            for (const id of source.ancestors(slot)) {
              const wasIndexed = before.total(id) > SMALL_BRANCH;
              const indexed = after.total(id) > SMALL_BRANCH;
              if (wasIndexed !== indexed) return;
            }
          }
          changes.push(slot);
        }
        if (slot % 32 === 31) yield;
      }
    }
    yield;
  }
  return changes;
}

export function* decide<Id extends PretableRowId>(
  rule: EligibilityRule<Id>,
  source: Source<Id>,
  before: Source<Id>,
  previous: Decisions<Id> | undefined,
  changes: number[] | undefined,
  reserve: (bytes: number) => void,
): Generator<void | "rule", Decisions<Id>> {
  const base = changes ? previous : undefined;
  const counts = (
    base?.counts ?? createPersistentMap<PretableGroupId, number>()
  ).asTransient();
  const words = Math.ceil(source.capacity / 32);
  // Include the model's lazily materialized weak identity tokens even when
  // another surface can share them. The actual slot vector is model storage.
  const tokens = 192 * Math.ceil(source.capacity / source.chunkSize);
  const bytes = (size: number) => 512 + tokens + words * 4 + COUNT_BYTES * size;
  reserve(bytes(counts.size));
  const bits = new Uint32Array(words);
  let eligible = base?.eligible ?? 0;
  function adjust(path: readonly PretableGroupId[], delta: number) {
    if (!delta) return;
    eligible += delta;
    for (const id of path) {
      if (source.total(id) <= SMALL_BRANCH) continue;
      const old = counts.get(id) ?? 0;
      if (!old) reserve(bytes(counts.size + 1));
      if (old + delta === 0) counts.delete(id);
      else counts.set(id, old + delta);
    }
  }

  if (base && changes) {
    bits.set(base.bits);
    for (const slot of changes) {
      if (allows(bits, slot) && before.matches(slot))
        adjust(before.ancestors(slot), -1);
      const record = source.recordAt(slot);
      const allowed = record && evaluate(rule, record) === true;
      if (record) yield "rule";
      else yield;
      if (allowed) {
        bits[slot >>> 5]! |= 1 << (slot & 31);
        if (source.matches(slot)) adjust(source.ancestors(slot), 1);
      } else bits[slot >>> 5]! &= ~(1 << (slot & 31));
    }
  } else {
    // Query plans can replace model metadata without changing saved rows.
    // A new local owner may also bind the same immutable rows at new slots.
    const sameModel = source.model === before.model;
    for (let slot = 0; slot < source.capacity; slot++) {
      const record = source.recordAt(slot);
      if (record) {
        const oldSlot =
          previous && !sameModel ? before.slotOf(record.rowId) : slot;
        if (
          previous &&
          oldSlot !== undefined &&
          (sameModel
            ? retainedRow(before, source, slot)
            : before.recordAt(oldSlot)?.row === record.row)
        ) {
          if (allows(previous.bits, oldSlot))
            bits[slot >>> 5]! |= 1 << (slot & 31);
        } else {
          const allowed = evaluate(rule, record) === true;
          yield "rule";
          if (allowed) bits[slot >>> 5]! |= 1 << (slot & 31);
          continue;
        }
      }
      if (slot % 16 === 15) yield;
    }
    let path: readonly PretableGroupId[] = [];
    let delta = 0;
    let units = 0;
    for (const slot of source.matchingSlots(undefined, (next) => {
      adjust(path, delta);
      path = next;
      delta = 0;
    })) {
      if (allows(bits, slot)) delta++;
      if (++units % 32 === 0) yield;
    }
    adjust(path, delta);
  }
  return {
    rule,
    bits,
    eligible,
    bytes: bytes(counts.size),
    counts: counts.freeze(),
  };
}
