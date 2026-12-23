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
  let slice: { count: number; started: number; running: boolean } | undefined;
  function retain(keys?: Pick<ReadonlySet<string>, "has">) {
    revision++;
    for (const key of pending.keys()) {
      if (keys?.has(key)) continue;
      pending.delete(key);
      staged.delete(key);
    }
    if (!keys) {
      focused = new Set();
      slice = undefined;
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
  // A provider can synchronously declare another owner's focus while starting
  // a read. Leave the nested work staged until this start has been timed.
  function drain(keys: ReadonlySet<string>, timed: boolean) {
    if (!slice) {
      const current = { count: 0, started: performance.now(), running: false };
      slice = current;
      void Promise.resolve().then(() => {
        if (slice === current) slice = undefined;
      });
    }
    const batch = slice,
      expected = revision;
    if (batch.running) return;
    batch.running = true;
    try {
      for (const key of keys) {
        if (revision !== expected || batch.count >= batchSize) break;
        if (!staged.has(key)) continue;
        if (timed && batch.count && performance.now() - batch.started >= 2)
          break;
        batch.count++;
        start(key);
      }
    } finally {
      batch.running = false;
    }
  }
  function schedule() {
    if (!staged.size || timer) return;
    const task = {
      handle: setTimeout(() => {
        if (timer !== task) return;
        timer = undefined;
        slice = undefined;
        drain(new Set([...focused, ...staged]), true);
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
      revision++;
      const large = size > batchSize;
      drain(large ? focus : new Set([...focus, ...staged]), large);
      cancelIdleTimer();
      schedule();
    },
  };
}
