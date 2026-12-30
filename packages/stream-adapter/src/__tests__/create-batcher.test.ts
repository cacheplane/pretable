import { describe, expect, test, vi, beforeEach, afterEach } from "vitest";
import { createBatcher } from "../create-batcher";
import type { RowModelLike } from "../types";

type TestRow = {
  id: string;
  name: string;
  score: number;
};

function createMockGrid(): RowModelLike<TestRow, string> & {
  calls: Array<{
    add?: TestRow[];
    update?: { id: string; changes: Partial<TestRow> }[];
    remove?: string[];
  }>;
} {
  const calls: Array<{
    add?: TestRow[];
    update?: { id: string; changes: Partial<TestRow> }[];
    remove?: string[];
  }> = [];
  return {
    calls,
    applyTransaction(tx) {
      calls.push(tx);
    },
  };
}

describe("createBatcher", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test("coalesces multiple add calls into single RAF flush", async () => {
    const grid = createMockGrid();
    const batcher = createBatcher(grid);

    batcher.add([{ id: "1", name: "Alice", score: 10 }]);
    batcher.add([{ id: "2", name: "Bob", score: 20 }]);

    expect(grid.calls).toHaveLength(0);

    await vi.advanceTimersToNextTimerAsync();

    expect(grid.calls).toHaveLength(1);
    expect(grid.calls[0].add).toEqual([
      { id: "1", name: "Alice", score: 10 },
      { id: "2", name: "Bob", score: 20 },
    ]);

    batcher.dispose();
  });

  test("coalesces mixed add, update, remove into single transaction", async () => {
    const grid = createMockGrid();
    const batcher = createBatcher(grid);

    batcher.add([{ id: "1", name: "Alice", score: 10 }]);
    batcher.update([{ id: "3", changes: { score: 99 } }]);
    batcher.remove(["2"]);

    await vi.advanceTimersToNextTimerAsync();

    expect(grid.calls).toHaveLength(1);
    expect(grid.calls[0]).toEqual({
      add: [{ id: "1", name: "Alice", score: 10 }],
      update: [{ id: "3", changes: { score: 99 } }],
      remove: ["2"],
    });

    batcher.dispose();
  });

  test("flush() applies immediately and cancels pending RAF", async () => {
    const grid = createMockGrid();
    const batcher = createBatcher(grid);

    batcher.add([{ id: "1", name: "Alice", score: 10 }]);
    batcher.flush();

    expect(grid.calls).toHaveLength(1);
    expect(grid.calls[0].add).toEqual([{ id: "1", name: "Alice", score: 10 }]);

    await vi.advanceTimersToNextTimerAsync();
    expect(grid.calls).toHaveLength(1);

    batcher.dispose();
  });

  test("flush() with empty buffers does not call applyTransaction", () => {
    const grid = createMockGrid();
    const batcher = createBatcher(grid);

    batcher.flush();

    expect(grid.calls).toHaveLength(0);

    batcher.dispose();
  });

  test("dispose() cancels pending RAF and clears buffers", async () => {
    const grid = createMockGrid();
    const batcher = createBatcher(grid);

    batcher.add([{ id: "1", name: "Alice", score: 10 }]);
    batcher.dispose();

    await vi.advanceTimersToNextTimerAsync();

    expect(grid.calls).toHaveLength(0);
  });

  test("calls after dispose() are no-ops", async () => {
    const grid = createMockGrid();
    const batcher = createBatcher(grid);

    batcher.dispose();
    batcher.add([{ id: "1", name: "Alice", score: 10 }]);
    batcher.update([{ id: "1", changes: { score: 99 } }]);
    batcher.remove(["1"]);
    batcher.flush();

    await vi.advanceTimersToNextTimerAsync();

    expect(grid.calls).toHaveLength(0);
  });

  test("empty buffers after RAF do not trigger applyTransaction", async () => {
    const grid = createMockGrid();
    const batcher = createBatcher(grid);

    batcher.add([{ id: "1", name: "Alice", score: 10 }]);

    await vi.advanceTimersToNextTimerAsync();

    expect(grid.calls).toHaveLength(1);

    await vi.advanceTimersToNextTimerAsync();
    expect(grid.calls).toHaveLength(1);

    batcher.dispose();
  });

  test("new mutations after flush schedule a new RAF", async () => {
    const grid = createMockGrid();
    const batcher = createBatcher(grid);

    batcher.add([{ id: "1", name: "Alice", score: 10 }]);

    await vi.advanceTimersToNextTimerAsync();

    expect(grid.calls).toHaveLength(1);

    batcher.add([{ id: "2", name: "Bob", score: 20 }]);

    await vi.advanceTimersToNextTimerAsync();

    expect(grid.calls).toHaveLength(2);
    expect(grid.calls[1].add).toEqual([{ id: "2", name: "Bob", score: 20 }]);

    batcher.dispose();
  });

  test("scheduled transaction failures reject the error channel and make later callbacks inert", async () => {
    const applyError = new Error("grid boom");
    const calls: Array<{
      add?: TestRow[];
      update?: { id: string; changes: Partial<TestRow> }[];
      remove?: string[];
    }> = [];
    const grid: RowModelLike<TestRow, string> = {
      applyTransaction(tx) {
        calls.push(tx);
        throw applyError;
      },
    };
    const batcher = createBatcher(grid);

    batcher.add([{ id: "1", name: "Alice", score: 10 }]);

    await vi.advanceTimersToNextTimerAsync();
    await expect(batcher.error).rejects.toBe(applyError);
    expect(calls).toHaveLength(1);

    batcher.add([{ id: "2", name: "Bob", score: 20 }]);
    await vi.advanceTimersToNextTimerAsync();

    expect(calls).toHaveLength(1);
    expect(calls[0].add).toEqual([{ id: "1", name: "Alice", score: 10 }]);

    batcher.dispose();
  });

  test("preserves numeric IDs in coalesced updates", async () => {
    type NumericRow = { id: number; score: number };
    const calls: Array<{
      update?: { id: number; changes: Partial<NumericRow> }[];
    }> = [];
    const rowModel: RowModelLike<NumericRow, number> = {
      applyTransaction(transaction) {
        calls.push(transaction);
      },
    };
    const batcher = createBatcher(rowModel);

    batcher.update([
      { id: 7, changes: { score: 10 } },
      { id: 8, changes: { score: 20 } },
    ]);
    await vi.advanceTimersToNextTimerAsync();

    expect(calls).toEqual([
      {
        update: [
          { id: 7, changes: { score: 10 } },
          { id: 8, changes: { score: 20 } },
        ],
      },
    ]);
    batcher.dispose();
  });

  test("publishes an atomic detached transaction even when the model throws", () => {
    const captured: object[] = [];
    const rowModel: RowModelLike<TestRow, string> = {
      applyTransaction(transaction) {
        captured.push(transaction);
        throw new Error("reject");
      },
    };
    const batcher = createBatcher(rowModel);
    const update = { id: "1", changes: { score: 99 } };
    batcher.update([update]);

    expect(() => batcher.flush()).toThrow("reject");
    update.changes.score = 0;
    expect(captured).toEqual([
      { update: [{ id: "1", changes: { score: 99 } }] },
    ]);
    batcher.dispose();
  });

  describe("calls for the same row within one frame", () => {
    const alice: TestRow = { id: "1", name: "Alice", score: 10 };
    const bob: TestRow = { id: "2", name: "Bob", score: 20 };
    type Batcher = ReturnType<typeof createBatcher<TestRow, string>>;

    test.each<[string, (batcher: Batcher) => void, object[]]>([
      [
        "add then update folds the patches into the row, later ones winning",
        (batcher) => {
          batcher.add([alice, bob]);
          batcher.update([{ id: "1", changes: { name: "Al", score: 11 } }]);
          batcher.update([{ id: "1", changes: { score: 12 } }]);
        },
        [{ add: [{ id: "1", name: "Al", score: 12 }, bob] }],
      ],
      [
        "update then update merges the patches, later ones winning",
        (batcher) => {
          batcher.update([{ id: "1", changes: { name: "Al", score: 11 } }]);
          batcher.update([{ id: "2", changes: { score: 21 } }]);
          batcher.update([{ id: "1", changes: { score: 12 } }]);
        },
        [
          {
            update: [
              { id: "1", changes: { name: "Al", score: 12 } },
              { id: "2", changes: { score: 21 } },
            ],
          },
        ],
      ],
      [
        "add then remove sends nothing",
        (batcher) => {
          batcher.add([alice]);
          batcher.remove(["1"]);
        },
        [],
      ],
      [
        "add then remove leaves the other rows alone",
        (batcher) => {
          batcher.add([alice, bob]);
          batcher.remove(["1"]);
        },
        [{ add: [bob] }],
      ],
      [
        "add, remove, add keeps the last row, in its later position",
        (batcher) => {
          batcher.add([alice, bob]);
          batcher.remove(["1"]);
          batcher.add([{ ...alice, score: 11 }]);
        },
        [{ add: [bob, { ...alice, score: 11 }] }],
      ],
      [
        "update then remove sends only the remove",
        (batcher) => {
          batcher.update([{ id: "1", changes: { score: 11 } }]);
          batcher.remove(["1"]);
        },
        [{ remove: ["1"] }],
      ],
      [
        "remove then add is a replace, in two transactions",
        (batcher) => {
          batcher.remove(["1"]);
          batcher.add([alice]);
          batcher.update([{ id: "1", changes: { score: 11 } }]);
        },
        [{ remove: ["1"] }, { add: [{ ...alice, score: 11 }] }],
      ],
      [
        "remove then update leaves the model to report the unknown row",
        (batcher) => {
          batcher.remove(["1"]);
          batcher.update([{ id: "1", changes: { score: 11 } }]);
        },
        [{ remove: ["1"] }, { update: [{ id: "1", changes: { score: 11 } }] }],
      ],
      [
        "update then add leaves the model to judge the update first",
        (batcher) => {
          batcher.update([{ id: "1", changes: { score: 11 } }]);
          batcher.add([alice]);
        },
        [{ update: [{ id: "1", changes: { score: 11 } }] }, { add: [alice] }],
      ],
      [
        "a patch that changes the row's id is not hidden from the model",
        (batcher) => {
          batcher.add([alice]);
          batcher.update([{ id: "1", changes: { id: "9" } }]);
        },
        [{ add: [alice] }, { update: [{ id: "1", changes: { id: "9" } }] }],
      ],
      [
        "a row added twice reaches the model twice, for it to reject",
        (batcher) => {
          batcher.add([alice, alice]);
          batcher.remove(["1"]);
        },
        [{ add: [alice, alice] }, { remove: ["1"] }],
      ],
    ])("%s", async (_name, act, expected) => {
      const flushed = createMockGrid();
      const explicit = createBatcher(flushed);
      act(explicit);
      explicit.flush();
      expect(flushed.calls).toEqual(expected);
      explicit.dispose();

      const framed = createMockGrid();
      const scheduled = createBatcher(framed);
      act(scheduled);
      expect(framed.calls).toEqual([]);
      await vi.advanceTimersToNextTimerAsync();
      expect(framed.calls).toEqual(expected);
      scheduled.dispose();
    });

    test("does not write to the caller's rows or patches", () => {
      const batcher = createBatcher(createMockGrid());
      const row = Object.freeze({ ...alice });
      const changes = Object.freeze({ score: 11 });
      batcher.add([row]);
      batcher.update([{ id: "1", changes }]);
      batcher.update([{ id: "2", changes }]);
      batcher.update([{ id: "2", changes: { name: "Bo" } }]);
      batcher.flush();
      expect(row).toEqual(alice);
      expect(changes).toEqual({ score: 11 });
      batcher.dispose();
    });

    type SkuRow = { sku: number; id: string; stock: number };

    test("getRowId identifies rows whose key is not `id`", () => {
      const applyTransaction = vi.fn();
      const batcher = createBatcher<SkuRow, number>(
        { applyTransaction },
        { getRowId: (row) => row.sku },
      );
      batcher.add([{ sku: 7, id: "x", stock: 1 }]);
      batcher.update([{ id: 7, changes: { stock: 2 } }]);
      batcher.flush();
      expect(applyTransaction.mock.calls).toEqual([
        [{ add: [{ sku: 7, id: "x", stock: 2 }] }],
      ]);
      batcher.dispose();
    });

    test("rows it cannot identify are never mixed with updates or removes", () => {
      const applyTransaction = vi.fn();
      const batcher = createBatcher<Omit<SkuRow, "id">, number>({
        applyTransaction,
      });
      batcher.update([{ id: 6, changes: { stock: 5 } }]);
      batcher.add([{ sku: 7, stock: 1 }]);
      batcher.add([{ sku: 8, stock: 1 }]);
      batcher.update([{ id: 7, changes: { stock: 2 } }]);
      batcher.remove([8]);
      batcher.flush();
      expect(applyTransaction.mock.calls).toEqual([
        [{ update: [{ id: 6, changes: { stock: 5 } }] }],
        [
          {
            add: [
              { sku: 7, stock: 1 },
              { sku: 8, stock: 1 },
            ],
          },
        ],
        [{ update: [{ id: 7, changes: { stock: 2 } }], remove: [8] }],
      ]);
      batcher.dispose();
    });
  });
});
