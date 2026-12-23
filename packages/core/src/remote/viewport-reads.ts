// Match the scheduler's maximum physical concurrency. Enqueueing a read also
// validates its address and reserves cache metadata, even when all slots are busy.
const batchSize = 4;

export function createViewportReads(
  read: (key: string) => Promise<void>,
  settled: (key: string) => void,
) {
  // Object identity fences reissued keys even within one generation.
  const pending = new Map<string, object>();
  const staged = new Set<string>();
  let timer: { handle: ReturnType<typeof setTimeout> } | undefined;
  let focused: ReadonlySet<string> = new Set();
  let revision = 0;
  let eager: { count: number } | undefined;
  function retain(keys?: Pick<ReadonlySet<string>, "has">) {
    revision++;
    for (const key of pending.keys()) {
      if (keys?.has(key)) continue;
      pending.delete(key);
      staged.delete(key);
    }
    if (!keys) {
      focused = new Set();
      eager = undefined;
    }
    cancelIdleTimer();
  }
  function cancelIdleTimer() {
    if (!staged.size && timer) {
      clearTimeout(timer.handle);
      timer = undefined;
    }
  }
  function stage(key: string) {
    if (pending.has(key)) return;
    pending.set(key, {});
    staged.add(key);
  }
  function start(key: string) {
    if (!staged.delete(key)) return;
    const identity = pending.get(key)!;
    const finish = () => {
      if (pending.get(key) !== identity) return;
      pending.delete(key);
      settled(key);
    };
    void read(key).then(finish, finish);
  }
  function schedule() {
    if (!staged.size || timer) return;
    const task = {
      handle: setTimeout(() => {
        if (timer !== task) return;
        timer = undefined;
        // Starting a read may synchronously replace the entire generation.
        const expected = revision;
        const started = performance.now();
        let count = 0;
        for (const key of new Set([...focused, ...staged])) {
          if (revision !== expected) break;
          if (!staged.has(key)) continue;
          start(key);
          if (++count >= batchSize || performance.now() - started >= 2) break;
        }
        schedule();
      }, 0),
    };
    timer = task;
  }
  return {
    pending,
    stage,
    retain,
    dispatch(size: number, focus: ReadonlySet<string>) {
      focused = focus;
      // Synchronous declarations from several owners share one eager slice.
      const expected = ++revision;
      if (!eager) {
        const slice = (eager = { count: 0 });
        void Promise.resolve().then(() => {
          if (eager === slice) eager = undefined;
        });
      }
      const slice = eager;
      for (const key of size <= batchSize
        ? new Set([...focus, ...staged])
        : focus) {
        if (revision !== expected || slice.count >= batchSize) break;
        if (!staged.has(key)) continue;
        slice.count++;
        start(key);
      }
      cancelIdleTimer();
      schedule();
    },
  };
}
