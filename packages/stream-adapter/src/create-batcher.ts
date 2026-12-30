import { buildTransactions, type BatchOperation } from "./build-transactions";
import type { BatcherOptions, RowModelLike, TransactionBatcher } from "./types";

/**
 * Create a `requestAnimationFrame`-batched mutator that coalesces
 * `add` / `update` / `remove` calls into one `applyTransaction` per frame.
 * Use this when driving a row model from a stream that emits faster than the
 * browser can render.
 *
 * Calls for the same row within a frame are merged, in call order. A frame
 * takes more than one transaction only when one cannot express it, such as
 * removing a row and adding it back.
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
  const getRowId =
    options.getRowId ??
    ((row: TRow) => (row as TRow & { readonly id: TRowId }).id);
  let buffer: BatchOperation<TRow, TRowId>[] = [];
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
    if (buffer.length === 0) return;
    const operations = buffer;
    buffer = [];
    for (const transaction of buildTransactions(operations, getRowId)) {
      rowModel.applyTransaction(transaction);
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
      for (const row of rows) buffer.push({ kind: "add", row });
      scheduleFlush();
    },
    update(patches) {
      if (disposed) return;
      for (const { id, changes } of patches)
        buffer.push({ kind: "update", id, changes });
      scheduleFlush();
    },
    remove(ids) {
      if (disposed) return;
      for (const id of ids) buffer.push({ kind: "remove", id });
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
