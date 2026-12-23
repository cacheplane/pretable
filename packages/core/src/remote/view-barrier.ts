import type {
  PretableRemoteModelSnapshot,
  PretableRemotePreparedFrame,
  PretableRemoteViewHooks,
} from "./model-types";
import type { PretableRemoteSignal } from "./types";

interface Participant<TRow extends object> {
  hooks: PretableRemoteViewHooks<TRow>;
  cancel?(): void;
  presentation?: { previous: number; next: number; release(): void };
}

function discard(frame?: PretableRemotePreparedFrame) {
  try {
    frame?.cancel();
  } catch {
    /* Continue releasing the other views. */
  }
}

/** An attempt owns the deadline. Its abort signal cancels both an unresponsive
 * preparation and a stalled presentation, without awaiting user code. */
export function createViewBarrier<TRow extends object>() {
  const attached = new Set<Participant<TRow>>();
  let revision = 0;
  let cancelPreparation: (() => void) | undefined;

  function attach(hooks: PretableRemoteViewHooks<TRow>) {
    const participant: Participant<TRow> = { hooks };
    attached.add(participant);
    revision++;
    return {
      presented(generation: number) {
        if (participant.presentation?.next === generation)
          participant.presentation.release();
      },
      dispose() {
        if (!attached.delete(participant)) return;
        revision++;
        participant.cancel?.();
        participant.presentation?.release();
      },
    };
  }

  function revoke(generation?: number) {
    for (const view of [...attached]) {
      const active = view.presentation;
      if (
        !active ||
        (generation !== undefined && active.previous !== generation)
      )
        continue;
      // A failed revocation is not evidence that the old frame was released.
      try {
        view.hooks.revoke(active.previous);
        if (!view.hooks.deferRevocationRelease) active.release();
      } catch {
        // Keep the reservation until acknowledgement or detach.
      }
    }
  }

  async function prepare(
    previous: number,
    candidate: PretableRemoteModelSnapshot<TRow>,
    signal: PretableRemoteSignal,
  ) {
    if (cancelPreparation || [...attached].some((v) => v.presentation))
      throw new Error("Remote presentation in progress");
    const frames = new Map<Participant<TRow>, PretableRemotePreparedFrame>();
    let active = true;
    function cancel() {
      if (!active) return;
      active = false;
      signal.removeEventListener("abort", cancel);
      for (const view of [...attached]) view.cancel?.();
      cancelPreparation = undefined;
    }
    cancelPreparation = cancel;
    signal.addEventListener("abort", cancel, { once: true });
    function stage(view: Participant<TRow>) {
      const controller = new AbortController();
      return new Promise<void>((resolve, reject) => {
        if (!active || !attached.has(view)) return resolve();
        view.cancel = () => {
          delete view.cancel;
          const frame = frames.get(view);
          frames.delete(view);
          controller.abort();
          resolve();
          discard(frame);
        };
        void view.hooks.prepare(candidate, controller.signal).then((frame) => {
          if (controller.signal.aborted) discard(frame);
          else frames.set(view, frame);
          resolve();
        }, reject);
      });
    }
    try {
      if (signal.aborted) cancel();
      await Promise.all([...attached].map(stage));
      if (!active) throw new Error("Remote presentation cancelled");
    } catch (error) {
      cancel();
      throw error;
    }
    let checked: number | undefined;
    function ready() {
      checked = undefined;
      const before = revision;
      if (!active || frames.size !== attached.size) return false;
      for (const frame of [...frames.values()]) {
        if (!frame.ready() || !active || before !== revision) return false;
      }
      checked = revision;
      return true;
    }
    return {
      ready,
      valid: () => active && checked === revision,
      cancel,
      commit() {
        // No callbacks between the caller's final readiness check and the
        // acknowledgement barrier. The model has already installed B.
        if (!active || checked !== revision)
          throw new Error("Remote presentation changed");
        active = false;
        cancelPreparation = undefined;
        signal.removeEventListener("abort", cancel);
        // Install all acknowledgement slots before any commit can reenter.
        const waiting = [...frames.keys()].map(
          (view) =>
            new Promise<void>((resolve) => {
              delete view.cancel;
              view.presentation = {
                previous,
                next: candidate.generation,
                release() {
                  delete view.presentation;
                  resolve();
                },
              };
            }),
        );
        const abort = () => revoke(previous);
        signal.addEventListener("abort", abort, { once: true });
        const presented = Promise.all(waiting).then(() =>
          signal.removeEventListener("abort", abort),
        );
        let failed = false;
        for (const [view, frame] of frames) {
          if (!view.presentation || failed) {
            discard(frame);
            continue;
          }
          try {
            frame.commit();
          } catch {
            failed = true;
            discard(frame);
          }
        }
        frames.clear();
        if (!failed) return presented;
        revoke(previous);
        return presented.then(() => {
          throw new Error("Remote presentation failed");
        });
      },
    };
  }
  return {
    attach,
    prepare,
    revoke,
    reset() {
      cancelPreparation?.();
      revoke();
    },
  };
}
