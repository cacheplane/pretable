import { describe, expect, test, vi } from "vitest";

import type { LocalRowModelInstrumentation } from "../diagnostics";
import { compileQuery, createColumnHelper } from "../index";
import { instrumentOrderStatisticTree } from "../persistent/order-statistic-tree";
import { PackedMap } from "../persistent/packed-map";
import * as persistentMap from "../persistent/persistent-map";
import { buildInitialRowStoreCooperatively, buildRowStore } from "../row-store";
import { createSlotAllocator } from "../slot-allocator";
import { SLOT_VECTOR_CHUNK, slotVectorGet } from "../slot-vector";

interface Row {
  id: number | string;
  score: number;
}

function fixture(
  rows: readonly Row[],
  rowGroups: { columnId: "score" }[] = [],
) {
  const getRowId = vi.fn((row: Row) => row.id);
  const score = vi.fn((row: Row) => row.score);
  const columns = [
    createColumnHelper<Row>().accessor("score", score, { type: "number" }),
  ] as const;
  const queryPlan = compileQuery<typeof columns>({
    derivations: columns,
    query: {
      filters: [],
      sort: [{ columnId: "score", direction: "asc" }],
      rowGroups,
    },
  });
  return {
    rows,
    getRowId,
    score,
    queryPlan,
    grouped: rowGroups.length > 0,
    slots: createSlotAllocator(),
  };
}

function finish<T>(build: Generator<string, T>) {
  let step = build.next();
  while (!step.done) step = build.next();
  return step.value;
}

test.each(["synchronous", "cooperative"])(
  "%s source order copies one packed ID bucket and preserves the original on split",
  (mode) => {
    const input = fixture(
      Array.from({ length: 32 }, (_, id) => ({ id, score: id })),
    );
    const { sourceOrder } =
      mode === "synchronous"
        ? buildRowStore(input)
        : finish(buildInitialRowStoreCooperatively(input));
    const stats = {
      work: { hamtNodesCopied: 0, orderNodesCopied: 0 },
    } as LocalRowModelInstrumentation;
    const draft = instrumentOrderStatisticTree(
      sourceOrder,
      stats,
    ).asTransient();
    draft.insertOrReplace({ rowId: 0, sourceOrder: 32 });
    draft.insertOrReplace({ rowId: NaN, sourceOrder: 0 });
    draft.remove(1);
    const next = draft.freeze();

    expect(next.rankOf(NaN)).toBe(0);
    expect(next.rankOf(0)).toBe(31);
    expect(next.get(1)).toBeUndefined();
    expect(sourceOrder.get(NaN)).toBeUndefined();
    expect(sourceOrder.rankOf(0)).toBe(0);
    expect(sourceOrder.rankOf(1)).toBe(1);
    expect(stats.work.hamtNodesCopied).toBe(1);
  },
);

describe("cooperative initial row store", () => {
  test("captures, checks IDs, inspects, and evaluates one row at a time", () => {
    const rows = [
      { id: 2, score: 1 },
      { id: 1, score: 2 },
    ];
    const reads: string[] = [];
    const input = fixture(
      new Proxy(rows, {
        get(target, key, receiver) {
          if (key === "0" || key === "1") reads.push(key);
          return Reflect.get(target, key, receiver);
        },
      }),
    );
    const build = buildInitialRowStoreCooperatively(input);
    expect(reads).toEqual([]);
    for (let i = 0; i < rows.length; i++) {
      expect(build.next().value).toBe("validating");
      expect(reads).toHaveLength(i + 1);
      expect(input.getRowId).not.toHaveBeenCalled();
    }
    for (let i = 0; i < rows.length; i++) {
      expect(build.next().value).toBe("validating");
      expect(input.getRowId).toHaveBeenCalledTimes(i + 1);
      expect(Object.isFrozen(rows[0])).toBe(false);
    }
    for (const row of rows) {
      expect(build.next().value).toBe("validating");
      expect(Object.isFrozen(row)).toBe(true);
      expect(input.score).not.toHaveBeenCalled();
    }
    expect(build.next().value).toBe("evaluating");
    expect(input.score).not.toHaveBeenCalled();
    for (let i = 0; i < rows.length; i++) {
      expect(build.next().value).toBe("evaluating");
      expect(input.score).toHaveBeenCalledTimes(i + 1);
      expect(input.slots.capacity).toBe(i + 1);
    }
    expect(build.next().done).toBe(true);
    expect(reads).toEqual(["0", "1"]);
  });

  test("enters evaluation even for an empty store", () => {
    const build = buildInitialRowStoreCooperatively(fixture([]));
    expect(build.next().value).toBe("evaluating");
    expect(build.next().done).toBe(true);
  });

  test("wraps ID failures before inspecting any row", () => {
    const input = fixture([{ id: 2, score: 1 }]);
    const cause = new Error("bad ID");
    input.getRowId.mockImplementation(() => {
      throw cause;
    });
    expect(() => finish(buildInitialRowStoreCooperatively(input))).toThrow(
      expect.objectContaining({
        code: "derivation-failed",
        operation: "set-rows",
        cause,
      }),
    );
    expect(Object.isFrozen(input.rows[0])).toBe(false);
  });

  test.each([0, SLOT_VECTOR_CHUNK + 1])(
    "matches synchronous records and order for %i rows",
    (count) => {
      const rows = Array.from({ length: count }, (_, index) => ({
        id: count - index,
        score: index % 4,
      }));
      if (count > 0) Object.seal(rows[0]);
      const store = finish(buildInitialRowStoreCooperatively(fixture(rows)));
      const sync = buildRowStore(fixture(rows));
      expect(store.rows.size).toBe(count);
      expect(store.diagnostics).toEqual(sync.diagnostics);
      expect([...store.sourceOrder.entries()]).toEqual([
        ...sync.sourceOrder.entries(),
      ]);
      expect(store.recordsBySlot).toEqual(sync.recordsBySlot);
      for (const record of sync.records) {
        const current = store.rows.get(record.rowId);
        expect(current).toBe(slotVectorGet(store.recordsBySlot, record.slot));
        expect(current?.row).toBe(record.row);
      }
    },
  );

  test("wraps a late iterator failure before reading any IDs", () => {
    const cause = new Error("unreadable");
    const rows = [{ id: 1, score: 1 }];
    Object.defineProperty(rows, 1, {
      get() {
        throw cause;
      },
    });
    const input = fixture(rows);
    expect(() => finish(buildInitialRowStoreCooperatively(input))).toThrow(
      expect.objectContaining({
        code: "derivation-failed",
        operation: "set-rows",
        cause,
      }),
    );
    expect(input.getRowId).not.toHaveBeenCalled();
  });

  describe.each([false, true])("ID validation with grouped=%s", (grouped) => {
    const groups = grouped ? [{ columnId: "score" } as const] : [];

    test("validates IDs from zero through the row count without a map", () => {
      const rows = Array.from({ length: 64 }, (_, score) => ({
        id: score === 63 ? 64 : score,
        score,
      }));
      const input = fixture(rows, groups);
      const build = buildInitialRowStoreCooperatively(input);
      const maps = vi.spyOn(persistentMap, "createPersistentMap");
      const packed = vi.spyOn(PackedMap.prototype, "asTransient");
      try {
        // Stop before evaluation builds the permanent row and order indexes.
        let step = build.next();
        while (step.value === "validating") step = build.next();
        expect(step.value).toBe("evaluating");
        expect(input.getRowId).toHaveBeenCalledTimes(rows.length);
        expect(maps).not.toHaveBeenCalled();
        expect(packed).not.toHaveBeenCalled();
      } finally {
        maps.mockRestore();
        packed.mockRestore();
      }
    });

    test.each([
      [-0, 0],
      [31, 31],
      [32, 32],
      [33, 33],
      [NaN, NaN],
      ["32", "32"],
    ])(
      "rejects duplicate %s in mixed IDs before inspection",
      (first, duplicate) => {
        // Exactly 32 rows. ID 32 needs a second word and 33 is out of range.
        const ids = [
          first,
          -1,
          1.5,
          "1",
          2 ** 32 + 1,
          ...Array.from({ length: 26 }, (_, i) => i + 1),
          duplicate,
        ];
        const input = fixture(
          ids.map((id, score) => ({ id, score })),
          groups,
        );
        expect(() => finish(buildInitialRowStoreCooperatively(input))).toThrow(
          expect.objectContaining({
            code: "duplicate-row-id",
            rowId: duplicate,
          }),
        );
        expect(input.getRowId).toHaveBeenCalledTimes(ids.length);
        expect(input.score).not.toHaveBeenCalled();
        expect(Object.isFrozen(input.rows[0])).toBe(false);
      },
    );
  });

  test("grouped validation uses the regular trie for strings before reading group values", () => {
    const input = fixture(
      [
        { id: "1", score: 1 },
        { id: "1", score: 2 },
      ],
      [{ columnId: "score" }],
    );
    const maps = vi.spyOn(persistentMap, "createPersistentMap");
    try {
      const build = buildInitialRowStoreCooperatively(input);
      for (let i = 0; i < input.rows.length; i++) {
        expect(build.next().value).toBe("validating");
      }
      expect(input.getRowId).not.toHaveBeenCalled();
      expect(() => finish(build)).toThrow(
        expect.objectContaining({ code: "duplicate-row-id", rowId: "1" }),
      );
      expect(input.score).not.toHaveBeenCalled();
      expect(Object.isFrozen(input.rows[0])).toBe(false);
      expect(maps).toHaveBeenCalledOnce();
    } finally {
      maps.mockRestore();
    }
  });

  test.each([
    [-1, -1],
    [NaN, NaN],
    [1e9, 1e9],
  ])(
    "packed validation rejects %s and %s as duplicates after a bucket split",
    (first, duplicate) => {
      // Each fractional ID and its string share a hash but are distinct IDs.
      const mixed = Array.from({ length: 20 }, (_, i) => [
        i + 0.5,
        String(i + 0.5),
      ]).flat();
      const input = fixture(
        [first, ...mixed, duplicate].map((id, score) => ({ id, score })),
      );
      const drafts = vi.spyOn(PackedMap.prototype, "asTransient");
      try {
        expect(() => finish(buildInitialRowStoreCooperatively(input))).toThrow(
          expect.objectContaining({
            code: "duplicate-row-id",
            operation: "set-rows",
            rowId: duplicate,
          }),
        );
        expect(Object.isFrozen(input.rows[0])).toBe(false);
        expect(input.score).not.toHaveBeenCalled();
        expect(drafts).toHaveReturnedWith(
          expect.objectContaining({ size: mixed.length + 1 }),
        );
      } finally {
        drafts.mockRestore();
      }
    },
  );

  test("fails a late integrity check before evaluating any row", () => {
    const unreadable = new Proxy(
      { id: 1, score: 1 },
      {
        ownKeys() {
          throw new Error("cannot inspect");
        },
      },
    );
    const input = fixture([{ id: 2, score: 2 }, unreadable]);
    expect(() => finish(buildInitialRowStoreCooperatively(input))).toThrow(
      expect.objectContaining({
        code: "derivation-failed",
        operation: "set-rows",
      }),
    );
    expect(input.score).not.toHaveBeenCalled();
  });

  test("propagates column failures before allocating the failed row's slot", () => {
    const input = fixture([{ id: 2, score: 1 }]);
    const cause = new Error("bad score");
    input.score.mockImplementation(() => {
      throw cause;
    });
    expect(() => finish(buildInitialRowStoreCooperatively(input))).toThrow(
      expect.objectContaining({
        code: "accessor-failed",
        columnId: "score",
        rowId: 2,
        cause,
      }),
    );
    expect(input.slots.capacity).toBe(0);
  });
});
