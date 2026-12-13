import type { PretableHistoryLease, PretableRowId } from "@pretable/core";

export interface HistorySource {
  subscribe(listener: () => void): () => void;
}

// A consumer may never settle its promise. Attach only the bridge's resolve
// and reject functions to it, so cancellation can unwind the grid's async
// frames (including a whole staged paste) without waiting on consumer code.
export function waitForLease<T>(
  history: HistorySource,
  lease: Pick<PretableHistoryLease<object, PretableRowId>, "reserve">,
  result: T | Promise<T>,
): Promise<T> {
  let unsubscribe: (() => void) | undefined;
  const pending = new Promise<T>((resolve, reject) => {
    const check = () => {
      if (!lease.reserve(0)) reject(new Error("History request ended"));
    };
    unsubscribe = history.subscribe(check);
    check();
    Promise.resolve(result).then(resolve, reject);
  });
  return pending.finally(() => unsubscribe?.());
}
