// Match the scheduler's maximum physical concurrency. Enqueueing a read also
// validates its address and reserves cache metadata, even when all slots are busy.
const batchSize = 4;

export function createViewportReads(
  read: (key: string) => Promise<void>,
  publish: () => void,
) {
  // Every missing key is pending immediately, including the part of an admitted
  // viewport that hasn't reached the scheduler. Repeated callers share its promise.
  const pending = new Map<string, Promise<void>>();
  const staged = new Map<string, (result: Promise<void> | void) => void>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  function retain(keys?: Pick<ReadonlySet<string>, "has">) {
    for (const key of pending.keys()) {
      if (keys?.has(key)) continue;
      pending.delete(key);
      staged.get(key)?.();
      staged.delete(key);
    }
    cancelIdleTimer();
  }
  function cancelIdleTimer() {
    if (!staged.size && timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  }
  function stage(key: string) {
    if (pending.has(key)) return;
    const promise = new Promise<void>((resolve) => staged.set(key, resolve));
    pending.set(key, promise);
    void promise.finally(() => {
      if (pending.get(key) !== promise) return;
      pending.delete(key);
      publish();
    });
  }
  function start(key: string) {
    const resolve = staged.get(key);
    if (!resolve) return;
    staged.delete(key);
    resolve(read(key));
  }
  function schedule() {
    if (!staged.size || timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      const started = performance.now();
      let count = 0;
      for (const key of staged.keys()) {
        start(key);
        if (++count >= batchSize || performance.now() - started >= 2) break;
      }
      schedule();
    }, 0);
  }
  return {
    pending,
    stage,
    retain,
    dispatch(size: number, focus?: string) {
      if (focus !== undefined) start(focus);
      // Keep small windows eager. Larger windows often follow the root commit
      // in the same turn, so give their first batch a fresh task as well.
      if (size <= batchSize) {
        for (const key of [...staged.keys()]) start(key);
      }
      cancelIdleTimer();
      schedule();
    },
  };
}
