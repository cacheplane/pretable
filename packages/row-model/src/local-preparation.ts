import {
  runCooperativeTransitionSlice,
  type CooperativeTransitionRuntime,
  type CooperativeTransitionScheduler,
} from "./cooperative-transition";

/** The current stage of local model preparation. @public */
export type PretablePreparationPhase =
  "validating" | "evaluating" | "indexing" | "finalizing";

/** Controls cooperative local model construction. @public */
export interface PretablePreparationOptions {
  /** Accepts an AbortSignal. Aborting before completion rejects with its reason. */
  readonly signal?: {
    readonly aborted: boolean;
    readonly reason?: unknown;
    addEventListener(
      type: "abort",
      listener: () => void,
      options?: { readonly once?: boolean },
    ): void;
    removeEventListener(type: "abort", listener: () => void): void;
  };
  /** Called once on entering each stage. Throwing rejects preparation. */
  readonly onPhaseChange?: (phase: PretablePreparationPhase) => void;
}

// Some hosts retain callbacks after cancellation. Keep their closure separate
// from the job so completed and cancelled turns release even the input rows.
function scheduleOnce(
  scheduler: CooperativeTransitionScheduler,
  task: (() => void) | undefined,
) {
  let inline = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function invoke() {
    const next = task;
    task = undefined;
    next?.();
  }
  try {
    const cancel = scheduler.schedule(() => {
      if (timer !== undefined || !task) return;
      if (inline) timer = setTimeout(invoke, 0);
      else invoke();
    });
    inline = false;
    return () => {
      task = undefined;
      if (timer !== undefined) clearTimeout(timer);
      try {
        cancel();
      } catch {
        /* Host cancellation is advisory. */
      }
    };
  } catch (error) {
    task = undefined;
    throw error;
  }
}

export function runPreparation<T>(
  work: Generator<PretablePreparationPhase, T>,
  runtime: CooperativeTransitionRuntime,
  { signal, onPhaseChange }: PretablePreparationOptions = {},
): Promise<T> {
  return new Promise((resolve, reject) => {
    let phase: PretablePreparationPhase | undefined;
    let cancel: (() => void) | undefined;
    let stopped = false;
    let stepping = false;

    function close() {
      // Closing a suspended generator runs iterator cleanup and releases drafts.
      try {
        work.return(undefined!);
      } catch {
        /* Preserve the original failure. */
      }
    }
    function stop(error: unknown) {
      if (stopped) return;
      stopped = true;
      reject(error);
      signal?.removeEventListener("abort", abort);
      if (!stepping) close();
      cancel?.();
    }
    function abort() {
      stop(
        signal?.reason === undefined
          ? Object.assign(new Error("Preparation aborted."), {
              name: "AbortError",
            })
          : signal.reason,
      );
    }
    function step() {
      if (stopped) return true;
      stepping = true;
      const result = work.next();
      stepping = false;
      if (stopped) {
        close();
        return true;
      }
      if (result.done) {
        signal?.removeEventListener("abort", abort);
        stopped = true;
        resolve(result.value);
        return true;
      }
      if (phase !== result.value) {
        phase = result.value;
        onPhaseChange?.(phase);
      }
      return stopped;
    }
    function run() {
      if (stopped) return;
      cancel = undefined;
      try {
        if (!runCooperativeTransitionSlice(runtime, step, true) && !stopped)
          schedule();
      } catch (error) {
        stop(error);
      }
    }
    function schedule() {
      cancel = scheduleOnce(runtime.scheduler, run);
      if (stopped) cancel();
    }
    if (signal?.aborted) return abort();
    signal?.addEventListener("abort", abort, { once: true });
    try {
      schedule();
    } catch (error) {
      stop(error);
    }
  });
}
