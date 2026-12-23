import {
  prepareCooperatively,
  type createPreparationQueue,
} from "./cooperative-work";
import {
  liveRecordsSteps,
  type LiveRecords,
  reserveLiveIngress,
  reserveLiveMetadata,
  watchRecord,
} from "./live-admission";
import { createLiveClock } from "./live-clock";
import {
  captureLiveSteps,
  validateLiveSteps,
  type LiveCapture,
  type VerifiedLiveProof,
} from "./live-proof";
import type { ModelRetention } from "./model-retention";
import type {
  PretableRemoteLiveController,
  PretableRemoteLiveSnapshot,
  PretableRemoteModelSnapshot,
} from "./model-types";
import { createModelView, ModelViewCache } from "./model-view";
import type { NotificationReplay } from "./notification-watch";
import type { createRemoteScheduler } from "./scheduler";
import type { createRemoteSessionController } from "./session";
import type { createViewportOwners } from "./viewport-owners";
import type {
  PretableRemoteCapabilities,
  PretableRemoteLiveResponse,
  PretableRemoteLiveValues,
  PretableRemoteQuery,
  PretableRemoteSession,
  PretableRemoteWatchedSession,
} from "./types";

interface Options<TRow extends object, TColumns> {
  source?: PretableRemoteLiveValues<TRow, TColumns>;
  capabilities: PretableRemoteCapabilities;
  blockSize: number;
  now: () => number;
  session: ReturnType<typeof createRemoteSessionController<TRow, TColumns>>;
  scheduler: ReturnType<typeof createRemoteScheduler>;
  retention: ModelRetention<TRow>;
  viewports: ReturnType<typeof createViewportOwners<TRow>>;
  prepareResponse: ReturnType<typeof createPreparationQueue>;
  snapshot(): PretableRemoteModelSnapshot<TRow>;
  query(): PretableRemoteQuery<TColumns> | undefined;
  notify(): void;
  clearDenied(session: PretableRemoteSession): void;
  install(
    candidate: PretableRemoteModelSnapshot<TRow>,
    cache: ModelViewCache<TRow>,
  ): void;
  startWatch(
    session: PretableRemoteWatchedSession,
    generation: number,
    lease: object,
    required?: string,
  ): void;
}

function sameSession(a: PretableRemoteSession, b: PretableRemoteSession) {
  return (
    a.sessionId === b.sessionId &&
    a.queryKey === b.queryKey &&
    a.resultToken === b.resultToken
  );
}

/** The clock owns one attempt through physical settlement and presentation.
 * No query, cursor or authorization information escapes via the controller. */
export function createLiveCoordinator<TRow extends object, TColumns>(
  options: Options<TRow, TColumns>,
) {
  const { source, session, scheduler, retention, viewports, notify } = options;
  const { cache } = retention;
  let state: PretableRemoteLiveSnapshot = Object.freeze({
    available: !!source,
    paused: false,
    pending: false,
  });
  let disposed = false;
  let installing: number | undefined;
  let replay: NotificationReplay | undefined;
  let retried = false;
  let revalidate: (() => boolean) | undefined;
  let retiring:
    { generation: number; session: PretableRemoteSession } | undefined;
  function update(patch: Partial<PretableRemoteLiveSnapshot>) {
    const next = { ...state, ...patch };
    if (
      next.paused === state.paused &&
      next.pending === state.pending &&
      next.recovery === state.recovery
    )
      return false;
    state = Object.freeze(next);
    return true;
  }
  function recover(recovery: "unavailable" | "structural" = "unavailable") {
    if (!disposed && update({ recovery, pending: false })) notify();
  }
  function target() {
    if (
      !source ||
      disposed ||
      state.paused ||
      state.recovery ||
      !state.pending ||
      !replay?.caughtUp
    )
      return;
    session.checkExpiry();
    const snapshot = options.snapshot();
    if (
      snapshot.status.state === "ready" &&
      state.pending &&
      !state.paused &&
      !state.recovery &&
      replay?.caughtUp
    )
      return { generation: snapshot.generation, cursor: replay.cursor };
  }
  function supportedScopes() {
    const scopes = viewports.summaryScopes();
    for (const scope of scopes)
      if (options.capabilities.summaries[scope] !== "same-version")
        scopes.delete(scope);
    return scopes;
  }
  function covered(capture: LiveCapture<TRow, TColumns>) {
    const ranges = session.getSnapshot().view?.ranges;
    const scopes = supportedScopes();
    return (
      ranges?.length === capture.ranges.length &&
      ranges.every((range, i) => range === capture.ranges[i]) &&
      capture.groups.size === retention.groups.size &&
      (capture.groups === retention.groups ||
        [...capture.groups].every(
          ([id, node]) => retention.groups.get(id) === node,
        )) &&
      capture.request.scopes.length === scopes.size &&
      capture.request.scopes.every((scope) => scopes.has(scope))
    );
  }

  const clock = createLiveClock<PretableRemoteLiveResponse<TRow>>({
    schedule: scheduler.schedule,
    target,
    begin(generation, attempt) {
      const base = session.watchedSession()!;
      const query = options.query()!;
      const next = generation + 1;
      let capture: LiveCapture<TRow, TColumns> | undefined;
      let metadata: ReturnType<typeof reserveLiveMetadata> | undefined;
      let releasePayload: (() => void) | undefined;
      let watchLease: object | undefined;
      let unpin: (() => void) | undefined;
      let proof: VerifiedLiveProof<TRow, TColumns> | undefined;
      function current() {
        if (!attempt.current()) return false;
        session.checkExpiry();
        if (
          proof?.session.expiresAt !== undefined &&
          options.now() >= proof.session.expiresAt
        )
          throw new Error("Expired successor");
        return (
          attempt.current() &&
          options.snapshot().generation === generation &&
          options.query() === query &&
          session.getSnapshot().state === "ready" &&
          !state.paused &&
          !state.recovery &&
          !!replay?.caughtUp
        );
      }
      function detach() {
        revalidate = undefined;
        capture = undefined;
        attempt.signal.removeEventListener("abort", detach);
      }
      function stillCovered() {
        if (!capture || !attempt.current()) return false;
        if (covered(capture)) return true;
        const exhausted = retried;
        retried = true;
        clock.cancel();
        // An abort listener may already have replaced the whole query.
        if (options.snapshot().generation === generation) {
          if (exhausted) recover();
          else clock.wake();
        }
        return false;
      }
      return {
        async prepare() {
          // The preceding capture may have become stale in a microtask
          // before dispatch. Nothing has reached the provider yet.
          capture = undefined;
          metadata?.release();
          metadata = reserveLiveMetadata(retention);
          const result = await prepareCooperatively(
            captureLiveSteps({
              query,
              base,
              target: base.changes,
              ranges: session.getSnapshot().view!.ranges,
              groups: retention.groups,
              scopes: supportedScopes(),
            }),
            attempt.signal,
            current,
          );
          if (result.ok) capture = result.value;
        },
        prepared: () => !!capture && covered(capture),
        pull(cursor, signal) {
          if (!capture) throw new Error("Missing live coverage");
          attempt.signal.addEventListener("abort", detach, { once: true });
          revalidate = stillCovered;
          const request = Object.freeze({
            ...capture.request,
            target: Object.freeze({ streamId: base.changes.streamId, cursor }),
          });
          capture = { ...capture, request };
          return source!.pull(request, signal);
        },
        async accept(response, cursor) {
          if (!current() || !stillCovered()) return;
          let data: LiveRecords | undefined;
          await options.prepareResponse(attempt.signal, async (budget) => {
            if (!current() || !stillCovered()) return;
            const answer = await prepareCooperatively(
              validateLiveSteps(capture!, response, cache.limits.responseBytes),
              attempt.signal,
              current,
              budget,
            );
            if (!answer.ok || !current()) return;
            if (answer.value.kind === "refused")
              return recover(answer.value.reason);
            proof = answer.value;
            if (!current() || !stillCovered()) return;
            const records = await prepareCooperatively(
              liveRecordsSteps(retention, next, proof),
              attempt.signal,
              current,
              budget,
            );
            if (!records.ok || !current() || !stillCovered()) return;
            data = records.value;
            metadata!.cover(data.metadata);
            releasePayload = reserveLiveIngress(retention, data.ingress);
            watchLease = cache.reserveIngress(1024);
            if (!watchLease) throw new RangeError("Successor watch capacity");
          });
          if (!current()) return;
          if (!proof || !watchLease || !data) {
            recover();
            return;
          }
          const candidate = session.prepareLive(generation, proof);
          if (!candidate) return recover();
          const watch = watchRecord(next, proof.session);
          while (current() && stillCovered()) {
            const { projectionRevision, continuityId } = options.snapshot();
            const geometry = retention.index(base.rootCount);
            const projection = new ModelViewCache<TRow>();
            const staged = await prepareCooperatively(
              projection.stage(candidate.snapshot, retention.groups, geometry),
              attempt.signal,
              current,
            );
            if (!staged.ok || !current() || !stillCovered()) return;
            if (projectionRevision !== options.snapshot().projectionRevision)
              continue;
            const { loading } = viewports.prepareTransfer();
            const frame = createModelView(
              candidate.snapshot,
              retention,
              query,
              options.capabilities,
              loading,
              new Set(),
              options.blockSize,
              projection,
              true,
              projectionRevision,
              continuityId,
              next,
            );
            const barrier = await viewports.prepare(frame, attempt.signal);
            try {
              if (!current() || !stillCovered()) return;
              const ready = barrier.ready();
              if (!current() || !candidate.current() || !stillCovered()) return;
              const transfer = viewports.prepareTransfer();
              const latest = transfer.loading;
              if (
                latest.size !== loading.size ||
                [...latest].some((key) => !loading.has(key)) ||
                !ready ||
                !barrier.valid() ||
                projectionRevision !== options.snapshot().projectionRevision
              ) {
                // A changed anchor is local. Yield even for synchronously ready views.
                await prepareCooperatively(
                  (function* () {
                    yield;
                  })(),
                  attempt.signal,
                  current,
                  { remaining: 0, started: performance.now() },
                );
                continue;
              }
              metadata!.cover(data.metadata);
              const plan = retention.prepareLive(
                next,
                data.records,
                watch,
                proof.validator.groupEvidenceBytes,
                data.shared,
                transfer,
              );
              if (!plan) return recover();
              if (!plan.valid() || !attempt.commit()) {
                plan.discard();
                return;
              }
              const required =
                replay!.cursor === cursor ? undefined : replay!.cursor;
              detach();
              unpin = plan.commit();
              viewports.retire();
              const cleanup = candidate.install();
              const successor = proof.session;
              // The installed session owns the proof now. A deferred
              // presentation must not keep the result alive after logout.
              proof = undefined;
              session.retainTopology(
                [...retention.groups.values()],
                retention.groups,
              );
              retiring = { generation, session: base };
              replay = undefined;
              retried = false;
              update({ pending: !!required });
              options.install(frame, projection);
              transfer.install();
              const installed = () =>
                !disposed &&
                session.getSnapshot().generation === next &&
                session.getSnapshot().state === "ready";
              try {
                let presented: Promise<void>;
                installing = next;
                try {
                  presented = barrier.commit();
                } finally {
                  installing = undefined;
                }
                if (installed()) {
                  const lease = watchLease;
                  watchLease = undefined;
                  options.startWatch(successor, next, lease, required);
                }
                if (installed()) viewports.replay();
                if (installed()) notify();
                return { presented };
              } finally {
                cleanup();
              }
            } finally {
              if (!attempt.committed) barrier.cancel();
            }
          }
        },
        discard: (response) => session.discardLive(base, response),
        fail(error) {
          if (
            error.code === "unauthorized" ||
            error.code === "expired" ||
            error.code === "consistency"
          ) {
            session.watchError(generation, error);
            if (error.code === "unauthorized") options.clearDenied(base);
          } else if (
            options.snapshot().generation ===
            (attempt.committed ? next : generation)
          )
            recover();
        },
        release() {
          detach();
          if (!attempt.committed) proof?.validator.dispose();
          if (watchLease) {
            cache.releaseIngress(watchLease);
            if (attempt.committed) retention.dropGlobal("watch:" + next);
          }
          if (unpin) {
            retiring = undefined;
            unpin();
          }
          releasePayload?.();
          metadata?.release();
          scheduler.wake();
        },
      };
    },
  });
  function pause(paused: boolean) {
    if (disposed || !source || state.recovery || !update({ paused })) return;
    if (paused) clock.cancel();
    else clock.wake();
    notify();
  }
  const controller: PretableRemoteLiveController = {
    getSnapshot: () => state,
    pause: () => pause(true),
    resume: () => pause(false),
  };
  return {
    controller,
    get installing() {
      return installing;
    },
    coverageChanged() {
      revalidate?.();
    },
    watch(
      generation: number,
      base: PretableRemoteWatchedSession,
      required?: string,
    ) {
      if (!source) return;
      return {
        required,
        update(next: NotificationReplay) {
          if (
            disposed ||
            options.snapshot().generation !== generation ||
            state.recovery
          )
            return;
          replay = next;
          const changed = update({
            pending: !!next.required || next.cursor !== base.changes.cursor,
          });
          if (!next.caughtUp) clock.cancel();
          else clock.wake();
          if (changed) notify();
        },
      };
    },
    stop(recovery: boolean) {
      replay = undefined;
      retried = false;
      update({
        pending: false,
        recovery: recovery && source ? "unavailable" : undefined,
      });
      clock.cancel(true);
    },
    failed() {
      if (!source) return;
      update({ recovery: "unavailable", pending: false });
      clock.cancel();
    },
    revoke(denied: PretableRemoteSession) {
      if (retiring && sameSession(retiring.session, denied))
        viewports.revoke(retiring.generation);
    },
    dispose() {
      disposed = true;
      clock.dispose();
    },
  };
}
