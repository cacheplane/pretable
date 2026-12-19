import {
  runCooperativeTransitionSlice,
  type CooperativeTransitionRuntime,
} from "./cooperative-transition";
import { PivotError } from "./pivot-projection";
import type { PretablePivotFailure, PretablePivotRequest } from "./pivot-types";

type Reason = PretablePivotFailure["reason"];
function failure(reason: Reason): PretablePivotFailure {
  return Object.freeze({
    status:
      reason === "unavailable" || reason === "cancelled" || reason === "stale"
        ? reason
        : "error",
    reason,
  });
}
export function failed(
  reason: Reason,
): PretablePivotRequest<PretablePivotFailure> {
  return Object.freeze({
    finished: Promise.resolve(failure(reason)),
    cancel() {},
  });
}

export function cleanup(cancel?: () => void) {
  try {
    cancel?.();
  } catch {
    /* Advisory cleanup cannot affect ownership or settlement. */
  }
}

interface Work<T, R> {
  scan: Generator<void, T>;
  valid: () => boolean;
  publish: (result: T) => R;
  discard: () => void;
}

// Pending requests and stale scheduler callbacks keep only a detachable job.
// Clear the generator (and its captured root) before calling host hooks.
export class PivotJob<T, R> {
  private active?: Work<T, R>;
  private unschedule?: () => void;
  private resolve!: (result: R | PretablePivotFailure) => void;
  readonly request: PretablePivotRequest<R | PretablePivotFailure> =
    Object.freeze({
      finished: new Promise<R | PretablePivotFailure>((resolve) => {
        this.resolve = resolve;
      }),
      cancel: () => this.stop("cancelled"),
    });

  constructor(private readonly runtime: CooperativeTransitionRuntime) {}
  start(work: Work<T, R>) {
    this.active = work;
    this.schedule();
  }
  stop(reason: Reason) {
    const active = this.active;
    if (!active) return;
    this.active = undefined;
    const cancel = this.unschedule;
    this.unschedule = undefined;
    active.discard();
    this.resolve(failure(reason));
    cleanup(cancel);
  }
  private schedule() {
    try {
      let inline = true;
      let called = false;
      let fallback: ReturnType<typeof setTimeout> | undefined;
      const cancel = this.runtime.scheduler.schedule(() => {
        if (called) return;
        called = true;
        // Even a scheduler that violates the queue contract cannot run a
        // full projection on the initiating call stack.
        if (inline) fallback = setTimeout(() => this.run(), 0);
        else this.run();
      });
      inline = false;
      const detach = () => {
        if (fallback !== undefined) clearTimeout(fallback);
        cancel();
      };
      if (this.active) this.unschedule = detach;
      else cleanup(detach);
    } catch {
      this.stop("accessor");
    }
  }
  private run() {
    const work = this.active;
    if (!work) return;
    this.unschedule = undefined;
    try {
      if (!work.valid() || !this.active) return this.stop("stale");
      let completed: T | undefined;
      const done = runCooperativeTransitionSlice(this.runtime, () => {
        if (!this.active) return true;
        const next = work.scan.next();
        if (next.done) completed = next.value;
        return !!next.done;
      });
      if (!this.active) return;
      if (!work.valid() || !this.active) return this.stop("stale");
      if (!done) return this.schedule();
      const result = work.publish(completed!);
      if (this.active) {
        this.active = undefined;
        this.resolve(result);
      }
    } catch (error) {
      this.stop(error instanceof PivotError ? error.reason : "accessor");
    }
  }
}
