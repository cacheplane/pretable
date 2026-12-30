import { buildTransactions, type BatchCall } from "./build-transactions";
import type { BatcherOptions, RowModelLike, TransactionBatcher } from "./types";

/**
 * Create a `requestAnimationFrame`-batched mutator that coalesces
 * `add` / `update` / `remove` calls into one `applyTransaction` per frame.
 * Use this when driving a row model from a stream that emits faster than the
 * browser can render.
 *
 * Calls for the same row within a frame are merged, in call order, using the
 * model's own `getRowId`. A frame takes more than one transaction only when one
 * cannot express it, such as adding a row and removing it. That flush is not
 * atomic: if the model rejects a transaction, the ones before it stay applied
 * and the rest are dropped.
 *
 * @example
 * ```ts
 * const batcher = createBatcher(rowModel);
 * batcher.add([{ id: "1", name: "Ada" }]);
 * batcher.update([{ id: "1", changes: { age: 36 } }]);
 * batcher.flush(); // optional — RAF will flush automatically
 * ```
 *
 * @public
 */
export function createBatcher<
  TRow extends object,
  TRowId extends string | number,
>(
  rowModel: RowModelLike<TRow, TRowId>,
  options: BatcherOptions<TRow, TRowId> = {},
): TransactionBatcher<TRow, TRowId> {
  const getRowId = options.getRowId ?? rowModel.getRowId;
  let buffer: BatchCall<TRow, TRowId>[] = [];
  let applying = false;
  let flushAgain = false;
  let rafId: number | null = null;
  let disposed = false;
  let rejectError!: (error: unknown) => void;
  const errorListeners = new Set<(error: unknown) => void>();
  let failed = false;
  let failure: unknown;
  const error = new Promise<never>((_resolve, reject) => {
    rejectError = reject;
  });
  // A connector may attach after the RAF callback fires. Keep that race from
  // surfacing as an unhandled rejection while preserving the rejection for
  // every consumer that awaits the public channel.
  error.catch(() => undefined);

  function fail(error: unknown): void {
    if (disposed) return;
    disposed = true;
    failed = true;
    failure = error;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    buffer = [];
    const listeners = [...errorListeners];
    errorListeners.clear();
    for (const listener of listeners) {
      try {
        listener(error);
      } catch {
        // A hostile observer cannot replace the exact model failure.
      }
    }
    rejectError(error);
  }

  function scheduleFlush(): void {
    if (rafId !== null || disposed) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      if (disposed) return;
      try {
        applyBuffered();
      } catch (error) {
        fail(error);
      }
    });
  }

  function applyBuffered(): void {
    // Applying a transaction runs subscribers. One that flushes must not get
    // ahead of the transactions still pending, so its calls go after them.
    if (applying) {
      flushAgain = true;
      return;
    }
    applying = true;
    try {
      do {
        flushAgain = false;
        const calls = buffer;
        buffer = [];
        for (const transaction of buildTransactions(calls, getRowId)) {
          rowModel.applyTransaction(transaction);
          if (disposed) return;
        }
      } while (flushAgain);
    } finally {
      applying = false;
      // Only a failure leaves a requested flush unmade. Its calls still count.
      if (flushAgain && buffer.length > 0) scheduleFlush();
      flushAgain = false;
    }
  }

  return {
    error,
    subscribeError(listener) {
      if (failed) {
        try {
          listener(failure);
        } catch {
          // Keep the exact model failure on `error` observable.
        }
        return () => undefined;
      }
      if (disposed) return () => undefined;
      errorListeners.add(listener);
      return () => errorListeners.delete(listener);
    },
    add(rows) {
      if (disposed) return;
      if (rows.length > 0) buffer.push({ kind: "add", rows: [...rows] });
      scheduleFlush();
    },
    update(patches) {
      if (disposed) return;
      if (patches.length > 0)
        buffer.push({ kind: "update", patches: [...patches] });
      scheduleFlush();
    },
    remove(ids) {
      if (disposed) return;
      if (ids.length > 0) buffer.push({ kind: "remove", ids: [...ids] });
      scheduleFlush();
    },
    flush() {
      if (disposed) return;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      applyBuffered();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      buffer = [];
      errorListeners.clear();
    },
  };
}
