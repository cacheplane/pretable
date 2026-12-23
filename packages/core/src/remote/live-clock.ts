import {
  createAcceptanceDeadline,
  type AcceptanceDeadline,
} from "./acceptance-deadline";
import type { createRemoteScheduler } from "./scheduler";
import type {
  PretableRemoteError,
  PretableRemoteResult,
  PretableRemoteSignal,
} from "./types";

export interface LiveAttempt {
  readonly signal: PretableRemoteSignal;
  readonly committed: boolean;
  /** Check on each preparation yield and presentation boundary. */
  current(): boolean;
  /** Fence the synchronous swap. After success, Pause must allow presentation. */
  commit(): boolean;
}

interface LiveOperation<T> {
  /** Capture coverage while holding a shared permit. The cursor can still change. */
  prepare?(): Promise<void>;
  /** Pure last check after all preparation and eligibility callbacks. */
  prepared?(): boolean;
  /** Call the provider synchronously with this final target and transport signal. */
  pull(
    cursor: string,
    signal: PretableRemoteSignal,
  ): Promise<PretableRemoteResult<T>>;
  /** Return the presentation barrier after commit, or wake without committing for a coverage retry. */
  accept(
    value: T,
    cursor: string,
  ): Promise<void | { presented: Promise<void> }>;
  /** Release any uncommitted session, including an untrusted late success. */
  discard(value: unknown): void;
  /** Bound to the original owner. Denials can arrive after cancellation. */
  fail(error: PretableRemoteError): void;
  /** Drop attempt resources after both transport and acceptance settle. */
  release?(): void;
}

interface Options<T> {
  schedule: ReturnType<typeof createRemoteScheduler>["schedule"];
  /** Read the latest linked cursor only if still eligible and caught up. */
  target(): { generation: number; cursor: string } | undefined;
  begin(generation: number, attempt: LiveAttempt): LiveOperation<T>;
}

/** One per model, across reconnects and manual replacements. The watch owns
 * the single pending cursor. A wake during work requests just one recheck. */
export function createLiveClock<T>(options: Options<T>) {
  let disposed = false;
  let pending = false;
  let checking = false;
  let nextStart = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active: { cancel(force: boolean): void } | undefined;

  function pump() {
    if (disposed || active || checking || timer !== undefined || !pending)
      return;
    // Checking session expiry may synchronously cancel or wake this clock.
    checking = true;
    let target;
    try {
      target = options.target();
    } finally {
      checking = false;
    }
    if (!pending) return;
    pending = false;
    if (!target || disposed) return;
    const delay = nextStart - performance.now();
    if (delay > 0) {
      pending = true;
      timer = setTimeout(() => {
        timer = undefined;
        pump();
      }, Math.ceil(delay));
      return;
    }
    void run(target.generation);
  }

  async function run(generation: number) {
    const owner = new AbortController();
    let committed = false;
    let deadline: AcceptanceDeadline | undefined;
    let acceptance: ReturnType<typeof createAcceptanceDeadline> | undefined;
    let physical: Promise<void> | undefined;
    let cursor: string | undefined;
    let consumed!: () => void;
    const acceptanceDone = new Promise<void>((done) => {
      consumed = done;
    });
    active = {
      cancel(force) {
        if (force || !committed) owner.abort();
      },
    };
    function fail(error: PretableRemoteError) {
      if (disposed) return;
      if (error.code === "unauthorized") {
        if (!owner.signal.aborted) pending = false;
        operation.fail({ code: "unauthorized", scope: "session" });
      } else if (!owner.signal.aborted) {
        pending = false;
        owner.abort();
        operation.fail(error);
      }
    }
    function current() {
      if (owner.signal.aborted || disposed) return false;
      if (acceptance) return acceptance.current();
      if (deadline && deadline.clock.now() >= deadline.at) {
        fail({ code: "timeout" });
        return false;
      }
      return true;
    }
    const operation = options.begin(generation, {
      signal: owner.signal,
      get committed() {
        return committed;
      },
      current,
      commit() {
        if (committed || !current()) return false;
        committed = true;
        return true;
      },
    });
    async function dispatch(
      signal: PretableRemoteSignal,
    ): Promise<PretableRemoteResult<T>> {
      function eligible() {
        const target = options.target();
        if (target?.generation === generation && current() && !signal.aborted)
          return target;
      }
      let latest = eligible();
      while (latest && operation.prepare) {
        await operation.prepare();
        latest = eligible();
        if (!latest || !operation.prepared || operation.prepared()) break;
      }
      if (!latest) {
        owner.abort();
        return { ok: false, error: { code: "cancelled" } };
      }
      cursor = latest.cursor;
      pending = false;
      nextStart = performance.now() + 1000;
      return operation.pull(cursor, signal);
    }
    try {
      let result: PretableRemoteResult<T> | undefined =
        await options.schedule<T>(
          {
            kind: "live",
            generation,
            key: "live",
            signal: owner.signal,
            acceptanceDone,
            onDeadline(value) {
              deadline = value;
            },
            onLateResult(result) {
              if (!result.ok && result.error.code === "unauthorized")
                fail(result.error);
            },
            onDiscardedResult: (value) => operation.discard(value),
          },
          (signal) => {
            const request = dispatch(signal);
            // Aborting settles the scheduler subscriber immediately. A provider
            // ignoring abort still owns the only live pull until this settles.
            physical = request.then(
              () => {},
              () => {},
            );
            return request;
          },
        );
      if (!result.ok) return fail(result.error);
      try {
        if (!current()) return;
        acceptance = createAcceptanceDeadline(
          owner.signal,
          deadline,
          () => !disposed,
          () => fail({ code: "timeout" }),
        );
        const accepted =
          current() && (await operation.accept(result.value, cursor!));
        if (accepted && committed) {
          // Presentation owns its retirement credit. Return the raw body and
          // serialized copy workspace so viewport reads can continue on B.
          result = undefined;
          consumed();
          await accepted.presented;
        }
        current();
      } finally {
        if (!committed && result) operation.discard(result.value);
      }
    } catch {
      fail({ code: "invalid-response" });
    } finally {
      acceptance?.dispose();
      consumed();
      await physical;
      operation.release?.();
      active = undefined;
      pump();
    }
  }

  function cancel(force = false) {
    pending = false;
    clearTimeout(timer);
    timer = undefined;
    active?.cancel(force);
  }

  return {
    wake() {
      if (disposed) return;
      pending = true;
      pump();
    },
    /** Pause/reconnect cancel only staging. Replacements also cancel presentation. */
    cancel,
    dispose() {
      disposed = true;
      cancel(true);
    },
  };
}
