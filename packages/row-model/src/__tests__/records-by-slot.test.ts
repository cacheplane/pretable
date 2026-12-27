import { describe, expect, test, vi } from "vitest";

import { createColumnHelper, createLocalRowModel } from "../index";
import { getLocalRowModelSlotInternalsForTesting } from "../create-local-row-model";
import { createInstrumentedLocalRowModel } from "../diagnostics";
import type { PretableRowId } from "../column-types";
import type { RevisionRoot } from "../internal-types";
import * as slots from "../slot-vector";
import { testMembershipBit } from "../membership-bitset";

const { forEachSlotEntry, slotVectorGet } = slots;

interface Row {
  id: string;
  value: number;
}
const helper = createColumnHelper<Row>();

function createModel(rows: readonly Row[]) {
  const columns = [helper.accessor("value", { type: "number" })] as const;
  return createLocalRowModel({
    rows,
    columns,
    getRowId: (row: Row) => row.id,
  });
}

function rootOf(model: object): RevisionRoot<object, PretableRowId, unknown> {
  return getLocalRowModelSlotInternalsForTesting(model).root;
}

/**
 * The Task 5 invariant, verbatim from the `recordsBySlot` doc comment:
 * `slotVectorGet(recordsBySlot, record.slot) === record` (IDENTITY) for every
 * record in `rows`, at every committed root — plus live-entry count parity,
 * so the vector holds nothing beyond the root's own rows (no stale binding
 * survives a removal), and every slot stays inside the root's self-described
 * capacity.
 */
function expectSlotInvariant(
  root: RevisionRoot<object, PretableRowId, unknown>,
): void {
  let recordCount = 0;
  for (const [, record] of root.rows.entries()) {
    recordCount += 1;
    expect(slotVectorGet(root.recordsBySlot, record.slot)).toBe(record);
    expect(record.slot).toBeLessThan(root.slotCapacity);
  }
  let liveEntries = 0;
  forEachSlotEntry(root.recordsBySlot, (value, slot) => {
    liveEntries += 1;
    expect(value.slot).toBe(slot);
  });
  expect(liveEntries).toBe(recordCount);
}

const ROWS: readonly Row[] = Object.freeze([
  { id: "a", value: 1 },
  { id: "b", value: 2 },
  { id: "c", value: 3 },
]);

describe("recordsBySlot", () => {
  test("invariant holds across the committed-revision script", async () => {
    const model = createModel(ROWS);

    // 1. Initial build.
    const initial = rootOf(model);
    expect(initial.slotCapacity).toBe(3);
    expectSlotInvariant(initial);

    // 2. Update transaction: the fresh record replaces the old binding.
    expect(
      model.applyTransaction({ update: [{ id: "b", changes: { value: 20 } }] }),
    ).toMatchObject({ updated: 1 });
    expectSlotInvariant(rootOf(model));

    // 3. Remove + add across two commits, reusing the released slot — with
    //    the held-snapshot pin: the root captured BEFORE the removal must
    //    keep binding the reused slot to the OLD record afterwards.
    const held = rootOf(model);
    const oldB = held.rows.get("b")!;
    expect(model.applyTransaction({ remove: ["b"] })).toMatchObject({
      removed: 1,
    });
    expectSlotInvariant(rootOf(model));
    expect(
      model.applyTransaction({ add: [{ id: "d", value: 4 }] }),
    ).toMatchObject({ added: 1 });
    const afterAdd = rootOf(model);
    // Control: the add genuinely reused b's released slot — without this the
    // held-snapshot pin below could pass vacuously.
    expect(afterAdd.rows.get("d")!.slot).toBe(oldB.slot);
    expectSlotInvariant(afterAdd);
    expect(slotVectorGet(held.recordsBySlot, oldB.slot)).toBe(oldB);
    expectSlotInvariant(held);

    // 4. setRows replacement. Rows before: a, c, d. Two retire (a, d), two
    //    ingest (e, f) — the transfer pool hands the retiring slots straight
    //    to the new rows, so a clear and a write land on the SAME slot in
    //    one commit and capacity does not grow.
    expect(
      model.setRows([
        { id: "c", value: 30 },
        { id: "e", value: 5 },
        { id: "f", value: 6 },
      ]),
    ).toMatchObject({ updated: 1, added: 2, removed: 2 });
    const replaced = rootOf(model);
    expect(replaced.slotCapacity).toBe(3);
    expectSlotInvariant(replaced);

    // 5. Filter-only setQuery (synchronous fast path). `rows` is the FULL
    //    set — filtering must not disturb a single slot binding.
    const filterTransition = model.setQuery({
      filters: [{ columnId: "value", operator: "gte", value: 6 }],
      sort: [],
      rowGroups: [],
    });
    await filterTransition.finished;
    expectSlotInvariant(rootOf(model));

    // 6. Sort-only setQuery (synchronous fast path).
    const sortTransition = model.setQuery({
      filters: [{ columnId: "value", operator: "gte", value: 6 }],
      sort: [{ columnId: "value", direction: "desc" }],
      rowGroups: [],
    });
    await sortTransition.finished;
    expectSlotInvariant(rootOf(model));

    model.dispose();
  });

  test("cooperative transition: the finished root carries the vector, including a mid-transition delta that grew the slot space", async () => {
    const model = createModel(ROWS);
    // Filter AND sort change together: no synchronous fast path, so this is
    // the cooperative-transition `finish` construction site.
    const transition = model.setQuery({
      filters: [{ columnId: "value", operator: "gte", value: 2 }],
      sort: [{ columnId: "value", direction: "desc" }],
      rowGroups: [],
    });
    // A commit during the transition becomes a replayed delta whose target
    // root allocated a slot BEYOND the captured root's capacity.
    expect(
      model.applyTransaction({ add: [{ id: "d", value: 9 }] }),
    ).toMatchObject({ added: 1 });
    expectSlotInvariant(rootOf(model));
    await transition.finished;
    const finished = rootOf(model);
    expect(finished.rows.get("d")).toBeDefined();
    // The finished root's domain must come from the delta TARGET's
    // self-described capacity, never the captured root's smaller one.
    expect(finished.slotCapacity).toBe(4);
    expectSlotInvariant(finished);
    model.dispose();
  });

  test("an effective transaction reports its COW chunk writes end to end", () => {
    // End-to-end wiring pin: the success path's `slotVectorWithAll` result
    // must actually land in the published work diagnostics — deleting the
    // `slotChunksTouched` accumulation in `transaction-draft.ts` fails here.
    const instrumented = createInstrumentedLocalRowModel({
      rows: ROWS,
      columns: [helper.accessor("value", { type: "number" })] as const,
      getRowId: (row: Row) => row.id,
    });
    expect(instrumented.diagnostics.read().work.slotChunksTouched).toBe(0);
    expect(
      instrumented.model.applyTransaction({
        update: [{ id: "b", changes: { value: 20 } }],
      }),
    ).toMatchObject({ updated: 1 });
    expect(
      instrumented.diagnostics.read().work.slotChunksTouched,
    ).toBeGreaterThanOrEqual(1);
    instrumented.model.dispose();
  });
});

const grouped = [{ columnId: "value" }] as const;

function startReplay(lane: "identity" | "evaluate" | "grouped") {
  const tasks: Array<() => void> = [];
  const model = createLocalRowModel({
    rows: Array.from({ length: 2 * slots.SLOT_VECTOR_CHUNK }, (_, i) => ({
      id: String(i),
      value: i % 2,
    })),
    columns: [helper.accessor("value", { type: "number" })] as const,
    getRowId: (row: Row) => row.id,
    query: {
      filters: [],
      sort: [],
      rowGroups: lane === "evaluate" ? grouped : [],
    },
    transitionScheduler: {
      schedule(task) {
        tasks.push(task);
        return () => {};
      },
    },
    transitionMaxUnitsPerSlice: 1,
  });
  const held = rootOf(model);
  const transition = model.setQuery({
    filters: [{ columnId: "value", operator: "gte", value: 1 }],
    sort: [{ columnId: "value", direction: "desc" }],
    rowGroups: lane === "grouped" ? grouped : [],
  });
  expect(model.getState().status.kind).toBe("rebuilding");
  return {
    model,
    transition,
    held,
    drain(afterSlice?: () => void) {
      while (tasks.length) {
        tasks.shift()!();
        afterSlice?.();
      }
    },
  };
}

test.each(["identity", "evaluate", "grouped"] as const)(
  "%s replay grows and reuses slots without a whole-vector sweep on append or finish",
  async (lane) => {
    const { model, transition, held, drain } = startReplay(lane);
    const original = held.rows.get("1")!;
    const walk = vi.spyOn(slots, "forEachSlotEntry");
    const writes = vi.spyOn(slots.SlotVectorBuilder.prototype, "write");
    try {
      model.applyTransaction({ remove: ["1"] });
      const removed = rootOf(model);
      model.applyTransaction({
        add: [
          { id: "reuse", value: 0 },
          { id: "grow", value: 1 },
        ],
      });
      model.applyTransaction({
        update: [{ id: "reuse", changes: { value: 1 } }],
        remove: ["3"],
      });
      const target = rootOf(model);
      expect(target.rows.get("reuse")!.slot).toBe(original.slot);
      expect(target.rows.get("grow")!.slot).toBe(held.slotCapacity);
      expect(walk.mock.calls.length).toBe(0);
      // At one unit per slice, even the publication slice may write at
      // most one slot. The first source unit ran before installing the spy.
      let previous = 0;
      let maxWrites = 0;
      drain(() => {
        const count = writes.mock.calls.length;
        maxWrites = Math.max(maxWrites, count - previous);
        previous = count;
      });
      await transition.finished;
      expect(maxWrites).toBe(lane === "identity" ? 0 : 1);
      if (lane !== "identity") expect(previous).toBeGreaterThan(held.rows.size);
      const published = rootOf(model);
      expect(published.recordsBySlot.chunks).toHaveLength(3);
      expect(slotVectorGet(published.recordsBySlot, original.slot)).toBe(
        published.rows.get("reuse"),
      );
      expect(
        slotVectorGet(published.recordsBySlot, held.rows.get("3")!.slot),
      ).toBeUndefined();
      expect(slotVectorGet(held.recordsBySlot, original.slot)).toBe(original);
      expect(
        slotVectorGet(removed.recordsBySlot, original.slot),
      ).toBeUndefined();
      if (lane !== "grouped") {
        expect(testMembershipBit(published.visibleSlots, original.slot)).toBe(
          true,
        );
        expect(
          testMembershipBit(published.visibleSlots, held.rows.get("3")!.slot),
        ).toBe(false);
      }
      if (lane === "identity") {
        expect(published.rows === target.rows).toBe(true);
        expect(published.recordsBySlot === target.recordsBySlot).toBe(true);
      }
      expectSlotInvariant(published);
    } finally {
      walk.mockRestore();
      writes.mockRestore();
      model.dispose();
    }
  },
);

test.each(["identity", "evaluate", "grouped"] as const)(
  "cancelling %s discards partial work and preserves the live and held bindings",
  async (lane) => {
    const { model, transition, held, drain } = startReplay(lane);
    model.applyTransaction({ remove: ["1"] });
    model.applyTransaction({ add: [{ id: "reuse", value: 1 }] });
    const target = rootOf(model);
    transition.cancel();
    drain();
    await expect(transition.finished).rejects.toMatchObject({
      reason: "cancelled",
    });
    expect(rootOf(model)).toBe(target);
    const slot = held.rows.get("1")!.slot;
    expect(slotVectorGet(target.recordsBySlot, slot)).toBe(
      target.rows.get("reuse"),
    );
    expect(slotVectorGet(held.recordsBySlot, slot)).toBe(held.rows.get("1"));
    model.dispose();
  },
);
