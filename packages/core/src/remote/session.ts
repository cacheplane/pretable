import type { VerifiedLiveProof } from "./live-proof";
import { validPositionIdentifier } from "./notification-watch";
import { ResponseCapacityError } from "./wire-cost";
import {
  createPreparationBudget,
  type PreparationBudget,
} from "./cooperative-work";
import {
  createAcceptanceDeadline,
  type AcceptanceDeadline,
} from "./acceptance-deadline";
import { canonicalRemoteRoute, prepareRemoteQuery } from "./query";
import {
  createResponseValidator,
  rangeAddress,
  snapshotWire,
  validateSession,
  validateRemoteResult,
} from "./validate-response";
import type {
  PretableRemoteError,
  PretableRemoteProvider,
  PretableRemoteNotifications,
  PretableRemotePosition,
  PretableRemoteWatchedSession,
  PretableRemoteQuery,
  PretableRemoteRange,
  PretableRemoteRangeRequest,
  PretableRemoteResult,
  PretableRemoteRoute,
  PretableRemoteSession,
  PretableRemoteSignal,
  PretableRemoteSummary,
} from "./types";

/** Internal composition boundary. The scheduler owns permits/retries; this
 * controller only owns acceptance. An invocation must settle after cancellation.
 * The callback checks ownership again when a queued permit eventually runs and
 * returns descriptor-validated envelopes so retry logic never reads raw provider
 * accessors. Success payload validation remains the acceptance layer's job. */
export interface RemoteInvocation {
  readonly kind: "open" | "read" | "summary" | "live";
  /** Resolves after consumer acceptance/discard, independently of transport settlement. */
  readonly acceptanceDone?: Promise<void>;
  readonly onDeadline?: (deadline: AcceptanceDeadline) => void;
  readonly retainedMetadataBytes?: number;
  readonly ownership?: number;
  readonly generation: number;
  /** Sensitive internal address; never log or persist it. */
  readonly key: string;
  readonly signal: PretableRemoteSignal;
  /** Initial root read shares the scheduler focused tier. */
  readonly root?: boolean;
  /** Scheduler-only normalized failures after caller settlement; acceptance permits only scoped revocation. */
  readonly onLateResult?: (result: PretableRemoteResult<unknown>) => void;
  /** Resource cleanup only, never data acceptance. Used for discarded opens. */
  readonly onDiscardedResult?: (value: unknown) => void;
}
export interface RemoteLifecycleReset {
  readonly generation: number;
  readonly reason:
    | "query"
    | "refresh"
    | "consistency"
    | "session-unauthorized"
    | "range-unauthorized"
    | "dispose";
  readonly range?: {
    readonly route: PretableRemoteRoute;
    readonly start: number;
    readonly end: number;
  };
}
export interface RemoteAdmission<TRow extends object> {
  readonly signal: PretableRemoteSignal;
  readonly current: () => boolean;
  readonly budget: PreparationBudget;
  readonly ownedBytes?: number;
  readonly creditKey?: string;
  readonly generation: number;
  readonly root: boolean;
  readonly session: PretableRemoteSession;
  readonly value: PretableRemoteRange<TRow> | PretableRemoteSummary;
}
export interface RemoteAdmissionPlan {
  readonly discard?: () => void;
  readonly retry?: () => boolean;
  readonly commit: () => boolean;
  readonly evictions: readonly {
    readonly route: PretableRemoteRoute;
    readonly start: number;
    readonly end: number;
  }[];
}
type RemoteInvoke = <T>(
  operation: RemoteInvocation,
  run: (signal?: PretableRemoteSignal) => Promise<PretableRemoteResult<T>>,
) => Promise<PretableRemoteResult<T>>;
interface Options<TRow extends object, TColumns> {
  readonly notifications?: PretableRemoteNotifications<TColumns>;
  readonly responseBytes?: number;
  readonly onCapacity?: (reason: "invalid-cost" | "metadata-capacity") => void;
  readonly reserveAdmission?: (input: {
    generation: number;
    value: PretableRemoteRange<TRow> | PretableRemoteSummary;
    ownedBytes: number;
  }) => Generator<void, { key: string; release(): void } | undefined>;
  readonly prepareResponse?: (
    signal: PretableRemoteSignal,
    work: (budget: PreparationBudget) => Promise<void>,
  ) => Promise<void>;
  readonly prepareQuery?: (generation: number) => boolean;
  readonly prepareSession?: (
    session: PretableRemoteSession,
    generation: number,
    changes?: PretableRemotePosition,
  ) => boolean;
  /** Preflight may run sizing code. Commit must be synchronous and callback-free. */
  readonly prepareAdmission?: (
    input: RemoteAdmission<TRow>,
  ) =>
    RemoteAdmissionPlan | undefined | Promise<RemoteAdmissionPlan | undefined>;
  readonly rootRangeSize?: number;
  readonly now?: () => number;
  readonly onReset?: (event: RemoteLifecycleReset) => void;
  /** A superseded result may still own an export after its view is gone. */
  readonly onRetiredDenial?: (session: PretableRemoteSession) => void;
  readonly invoke?: RemoteInvoke;
}
export interface RemoteSessionView<TRow extends object> {
  readonly session: PretableRemoteSession;
  readonly ranges: readonly PretableRemoteRange<TRow>[];
  readonly summaries: readonly PretableRemoteSummary[];
}
export interface RemoteSessionSnapshot<TRow extends object> {
  readonly rootRefused?: boolean;
  readonly state: "idle" | "loading" | "ready" | "stale" | "error" | "disposed";
  readonly generation: number;
  readonly view?: RemoteSessionView<TRow>;
  readonly error?: PretableRemoteError;
  readonly errors?: Readonly<Record<string, PretableRemoteError>>;
}
/** Internal until the model facade composes scheduling, cache, and selection.
 * Snapshots are immutable. Consumers retaining snapshots own that extra memory.
 * No sync observation dispatches I/O. No automatic retries or expiry restarts. */
export function createRemoteSessionController<TRow extends object, TColumns>(
  provider: PretableRemoteProvider<TRow, TColumns>,
  options: Options<NoInfer<TRow>, TColumns> = {},
) {
  type Validator = ReturnType<typeof createResponseValidator<TRow, TColumns>>;
  interface Context {
    generation: number;
    query: PretableRemoteQuery<TColumns>;
    queryKey: string;
    session?: PretableRemoteSession;
    changes?: PretableRemotePosition;
    validator?: Validator;
    owners: Map<string, AbortController>;
    requests: Map<string, PretableRemoteRangeRequest>;
    frozen: boolean;
    published: boolean;
    released: boolean;
  }
  function incomingReservation(c: Context, owner: AbortController) {
    let credit: { key: string; release(): void } | undefined;
    let installRange: (() => void) | undefined;
    const release = () => {
      installRange = undefined;
      credit?.release();
      credit = undefined;
    };
    owner.signal.addEventListener("abort", release, { once: true });
    return {
      get key() {
        return credit?.key;
      },
      prepareRange(range: PretableRemoteRange<TRow>) {
        installRange = c.validator!.prepareRange(range);
      },
      commitRange() {
        installRange!();
        installRange = undefined;
      },
      *prepare(
        value: PretableRemoteRange<TRow> | PretableRemoteSummary,
        ownedBytes: number,
      ): Generator<void, void> {
        if (!options.reserveAdmission) return;
        credit = yield* options.reserveAdmission({
          generation: c.generation,
          value,
          ownedBytes,
        });
        if (!credit) throw new ResponseCapacityError("metadata-capacity");
        if (owner.signal.aborted) release();
      },
      release() {
        owner.signal.removeEventListener("abort", release);
        release();
      },
    };
  }
  let generation = 0,
    disposed = false;
  let current: Context | undefined;
  let lastQuery: PretableRemoteQuery<TColumns> | undefined;
  let visibleGeneration: number | undefined;
  let visibleValidator: Validator | undefined;
  let visibleTopology: readonly {
    readonly route: PretableRemoteRoute;
    readonly childCount: number;
    readonly ordinal?: number;
  }[] = [];
  let ownerSequence = 0;
  const ownerIdentities = new WeakMap<AbortController, number>();
  const deadlines = new WeakMap<AbortController, AcceptanceDeadline>();
  let snapshot: RemoteSessionSnapshot<TRow> = Object.freeze({
    state: "idle",
    generation,
  });
  const listeners = new Set<() => void>();
  const invoked = new WeakSet<AbortController>();
  const completions = new WeakMap<
    AbortController,
    { promise: Promise<void>; resolve: () => void }
  >();
  const consumed = (owner: AbortController) =>
    completions.get(owner)?.resolve();
  const now = options.now ?? Date.now;
  const rootRangeSize =
    options.rootRangeSize ?? Math.min(50, provider.capabilities.maxRangeSize);
  if (
    !Number.isSafeInteger(rootRangeSize) ||
    rootRangeSize < 1 ||
    rootRangeSize > provider.capabilities.maxRangeSize
  )
    throw new Error("invalid root range size");
  function stage(next: RemoteSessionSnapshot<TRow>) {
    snapshot = Object.freeze(next);
    return snapshot;
  }
  function notify(expected: RemoteSessionSnapshot<TRow>) {
    for (const listener of [...listeners]) {
      if (snapshot !== expected) return;
      if (!listeners.has(listener)) continue;
      try {
        listener();
      } catch {
        /* Observers cannot interrupt acceptance. */
      }
    }
  }
  function publish(next: RemoteSessionSnapshot<TRow>) {
    notify(stage(next));
  }
  function active(c: Context) {
    return !disposed && current === c && c.generation === generation;
  }
  function reset(
    reason: RemoteLifecycleReset["reason"],
    range?: RemoteLifecycleReset["range"],
    resetGeneration = generation,
  ) {
    try {
      options.onReset?.(
        Object.freeze({
          generation: resetGeneration,
          reason,
          ...(range ? { range: snapshotWire(range) } : {}),
        }),
      );
    } catch {
      /* Composition observers cannot interrupt invalidation. */
    }
  }
  function release(session: PretableRemoteSession) {
    try {
      void provider.release(snapshotWire(session)).catch(() => {});
    } catch {
      /* Best effort, including synchronous adapter throws. */
    }
  }
  // Decode the resource identity independently. Even a malformed position
  // must not strand an otherwise valid provider session.
  function openBase(
    input: PretableRemoteSession,
    key: string,
  ): PretableRemoteResult<PretableRemoteSession> {
    if (!options.notifications) return validateSession(input, key);
    try {
      const base = {};
      for (const name of [
        "sessionId",
        "queryKey",
        "resultToken",
        "rootCount",
        "expiresAt",
      ]) {
        const descriptor = Object.getOwnPropertyDescriptor(input, name);
        if (descriptor) Object.defineProperty(base, name, descriptor);
      }
      return validateSession(base as PretableRemoteSession, key);
    } catch {
      return { ok: false, error: { code: "invalid-response" } };
    }
  }
  function position(
    input: PretableRemoteSession,
  ): PretableRemotePosition | undefined {
    try {
      if (
        Object.getPrototypeOf(input) !== Object.prototype ||
        Reflect.ownKeys(input).some(
          (key) =>
            typeof key !== "string" ||
            ![
              "sessionId",
              "queryKey",
              "resultToken",
              "rootCount",
              "expiresAt",
              "changes",
            ].includes(key),
        )
      )
        return;
      const d = Object.getOwnPropertyDescriptor(input, "changes");
      if (!d?.enumerable || !("value" in d)) return;
      const value = d.value;
      if (
        !value ||
        typeof value !== "object" ||
        Object.getPrototypeOf(value) !== Object.prototype ||
        Reflect.ownKeys(value).length !== 2
      )
        return;
      const stream = Object.getOwnPropertyDescriptor(value, "streamId");
      const position = Object.getOwnPropertyDescriptor(value, "cursor");
      if (
        stream?.enumerable &&
        "value" in stream &&
        validPositionIdentifier(stream.value) &&
        position?.enumerable &&
        "value" in position &&
        validPositionIdentifier(position.value)
      )
        return Object.freeze({
          streamId: stream.value,
          cursor: position.value,
        });
    } catch {
      /* Untrusted wire input. */
    }
  }
  /** Detach ownership before running any adapter/abort callbacks. The returned
   * cleanup touches only captured resources, never mutable current state. */
  function stop(c: Context): () => void {
    c.frozen = true;
    const owners = [...c.owners.values()];
    c.owners.clear();
    c.requests.clear();
    const session = !c.released ? c.session : undefined;
    if (session) c.released = true;
    if (c.validator !== visibleValidator) c.validator?.dispose();
    return () => {
      for (const owner of owners) {
        owner.abort();
        consumed(owner);
      }
      if (session) release(session);
    };
  }
  function purge() {
    visibleValidator?.dispose();
    visibleValidator = undefined;
    visibleGeneration = undefined;
    visibleTopology = [];
  }
  function owns(c: Context, key: string, owner: AbortController) {
    return (
      !disposed &&
      current === c &&
      c.generation === generation &&
      !c.frozen &&
      c.owners.get(key) === owner
    );
  }
  function ownerFor(c: Context, key: string) {
    const previous = c.owners.get(key);
    const owner = new AbortController();
    ownerIdentities.set(owner, ++ownerSequence);
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    completions.set(owner, { promise, resolve });
    if (previous) consumed(previous);
    c.owners.set(key, owner);
    previous?.abort();
    return owner;
  }
  function expired(c: Context): boolean {
    if (c.session?.expiresAt !== undefined && !c.frozen) {
      const time = now();
      if (!active(c)) return true;
      if (time >= c.session.expiresAt) handleError(c, { code: "expired" });
    }
    return !active(c) || c.frozen;
  }
  async function invoke<T>(
    c: Context,
    key: string,
    owner: AbortController,
    kind: RemoteInvocation["kind"],
    run: (signal: PretableRemoteSignal) => Promise<PretableRemoteResult<T>>,
    root = false,
  ): Promise<PretableRemoteResult<T>> {
    const guarded = async (
      signal: PretableRemoteSignal = owner.signal,
    ): Promise<PretableRemoteResult<T>> => {
      if (!owns(c, key, owner) || expired(c) || !owns(c, key, owner))
        return Promise.resolve<PretableRemoteResult<T>>({
          ok: false,
          error: { code: "cancelled" },
        });
      invoked.add(owner);
      let raw: unknown;
      try {
        raw = await run(signal);
      } catch {
        return { ok: false, error: { code: "transient" } };
      }
      const result = validateRemoteResult<T>(raw);
      // An abandoned open still owns a server resource, even when the scheduler
      // has already settled its caller or been disposed. Cleanup stays with the
      // physical provider call, and the acceptance path cannot release it twice.
      if (
        kind === "open" &&
        result.ok &&
        (signal.aborted || !owns(c, key, owner))
      ) {
        const abandoned = openBase(
          result.value as PretableRemoteSession,
          c.queryKey,
        );
        if (abandoned.ok) release(abandoned.value);
        return { ok: false, error: { code: "cancelled" } };
      }
      return result;
    };
    let answer: unknown;
    try {
      answer = await (options.invoke
        ? options.invoke(
            {
              kind,
              root,
              generation: c.generation,
              key,
              signal: owner.signal,
              acceptanceDone: completions.get(owner)?.promise,
              onDeadline: (deadline) => deadlines.set(owner, deadline),
              ownership: ownerIdentities.get(owner),
              retainedMetadataBytes:
                256 +
                6 *
                  JSON.stringify([c.query, c.session, c.requests.get(key)])
                    .length,
              ...(kind === "open"
                ? {
                    onDiscardedResult: (value: unknown) => {
                      const abandoned = openBase(
                        value as PretableRemoteSession,
                        c.queryKey,
                      );
                      if (abandoned.ok) release(abandoned.value);
                    },
                  }
                : {}),
              onLateResult: (result) => {
                acceptRevocation(c, owner, validateRemoteResult(result));
              },
            },
            guarded,
          )
        : guarded());
    } catch {
      return { ok: false, error: { code: "transient" } };
    }
    return validateRemoteResult<T>(answer);
  }
  /** Session-wide authorization has broader authority than a range attempt.
   * Only actually invoked requests can revoke their current context, even after
   * expiry or same-session retry supersession. A retiring context may revoke only
   * its exact still-owned stale view. Truly obsolete generations remain inert. */
  function acceptRevocation<T>(
    c: Context,
    owner: AbortController,
    response: PretableRemoteResult<T>,
  ): boolean {
    if (
      disposed ||
      !invoked.has(owner) ||
      response.ok ||
      response.error.code !== "unauthorized" ||
      response.error.scope !== "session"
    )
      return false;
    if (current === c && c.generation === generation) {
      handleError(c, response.error);
      return true;
    }
    const visible = snapshot.view?.session;
    if (
      c.validator &&
      c.validator === visibleValidator &&
      c.session &&
      visible &&
      c.session.sessionId === visible.sessionId &&
      c.session.queryKey === visible.queryKey &&
      c.session.resultToken === visible.resultToken
    ) {
      revokeVisible(c.generation);
      return true;
    }
    if (c.session) options.onRetiredDenial?.(c.session);
    return false;
  }
  function revokeVisible(ownerGeneration: number) {
    purge();
    const next = stage({
      state: current && !current.frozen ? "loading" : "error",
      generation,
      ...(current?.frozen && snapshot.error ? { error: snapshot.error } : {}),
    });
    reset("session-unauthorized", undefined, ownerGeneration);
    notify(next);
  }
  function viewWith(
    ranges: readonly PretableRemoteRange<TRow>[],
    summaries = snapshot.view?.summaries ?? [],
  ) {
    return Object.freeze({
      session: snapshot.view!.session,
      ranges: Object.freeze([...ranges]),
      summaries: Object.freeze([...summaries]),
    });
  }
  function evictRange(
    route: PretableRemoteRoute,
    start: number,
    end: number,
    silent = false,
  ) {
    if (!snapshot.view) return;
    const key = rangeAddress(route, start, end);
    const ranges = snapshot.view.ranges.filter(
      (r) => rangeAddress(r.route, r.start, r.end) !== key,
    );
    visibleValidator?.releaseRange(route, start, end);
    const errors = { ...snapshot.errors };
    delete errors[key];
    (silent ? stage : publish)({
      ...snapshot,
      view: viewWith(ranges),
      errors: Object.freeze(errors),
    });
  }
  function denyRange(
    c: Context,
    request: PretableRemoteRangeRequest,
  ): () => void {
    if (!snapshot.view || !c.published) return () => {};
    const cancelled: AbortController[] = [];
    const deniedRoute = canonicalRemoteRoute(request.route);
    const deniedGroups = snapshot.view.ranges
      .filter(
        (r) =>
          canonicalRemoteRoute(r.route) === deniedRoute &&
          r.start < request.end &&
          r.end > request.start,
      )
      .flatMap((r) =>
        r.entries.filter((n) => n.kind === "group").map((n) => n.route),
      );
    for (const group of visibleTopology) {
      if (
        group.ordinal !== undefined &&
        group.ordinal >= request.start &&
        group.ordinal < request.end &&
        canonicalRemoteRoute(group.route.slice(0, -1)) === deniedRoute
      )
        deniedGroups.push(group.route);
    }
    const removed = snapshot.view.ranges.filter(
      (r) =>
        (canonicalRemoteRoute(r.route) === deniedRoute &&
          r.start < request.end &&
          r.end > request.start) ||
        deniedGroups.some(
          (route) =>
            canonicalRemoteRoute(r.route.slice(0, route.length)) ===
            canonicalRemoteRoute(route),
        ),
    );
    // Revocation also invalidates still-pending overlapping attempts. Explicit
    // subsequent read calls may retry after the application recovers permission.
    for (const [key, pending] of c.requests) {
      const affected =
        (canonicalRemoteRoute(pending.route) === deniedRoute &&
          pending.start < request.end &&
          pending.end > request.start) ||
        deniedGroups.some(
          (route) =>
            canonicalRemoteRoute(pending.route.slice(0, route.length)) ===
            canonicalRemoteRoute(route),
        );
      if (affected) {
        const owner = c.owners.get(key);
        if (owner) cancelled.push(owner);
        c.owners.delete(key);
        c.requests.delete(key);
      }
    }
    for (const r of removed)
      visibleValidator?.releaseRange(r.route, r.start, r.end);
    for (const scope of ["filtered", "all"] as const) {
      const key = `summary:${scope}`;
      const owner = c.owners.get(key);
      if (owner) cancelled.push(owner);
      c.owners.delete(key);
    }
    visibleValidator?.releaseSummary("filtered");
    visibleValidator?.releaseSummary("all");
    stage({
      ...snapshot,
      view: viewWith(
        snapshot.view.ranges.filter((r) => !removed.includes(r)),
        [],
      ),
    });
    return () => {
      for (const owner of cancelled) owner.abort();
    };
  }
  function handleError(
    c: Context,
    error: PretableRemoteError,
    key?: string,
    request?: PretableRemoteRangeRequest,
  ) {
    if (!active(c)) return;
    let cleanup = () => {};
    let resetReason: RemoteLifecycleReset["reason"] | undefined;
    let resetRange: RemoteLifecycleReset["range"] | undefined;
    let next: RemoteSessionSnapshot<TRow>;
    if (
      (error.code === "consistency" && (c.published || !snapshot.view)) ||
      (error.code === "unauthorized" && error.scope === "session")
    ) {
      cleanup = stop(c);
      purge();
      resetReason =
        error.code === "consistency" ? "consistency" : "session-unauthorized";
      next = stage({ state: "error", generation: c.generation, error });
    } else if (error.code === "expired") {
      cleanup = stop(c);
      next = stage({
        state: snapshot.view ? "stale" : "error",
        generation: c.generation,
        ...(snapshot.view ? { view: snapshot.view } : {}),
        error,
      });
    } else {
      if (error.code === "unauthorized" && error.scope === "range" && request) {
        cleanup = denyRange(c, request);
        resetReason = "range-unauthorized";
        resetRange = request;
      }
      if (!c.published) cleanup = stop(c);
      next = stage({
        ...snapshot,
        state: snapshot.view ? (c.published ? "ready" : "stale") : "error",
        generation: c.generation,
        error,
        ...(key
          ? { errors: Object.freeze({ ...snapshot.errors, [key]: error }) }
          : {}),
      });
    }
    // Publish through the facade before adapter cleanup can reenter and
    // observe records that have just been revoked.
    try {
      if (resetReason) reset(resetReason, resetRange, c.generation);
      if (active(c) && snapshot === next) notify(next);
    } finally {
      cleanup();
    }
  }
  function notifyRefusal(root: boolean) {
    if (root) publish({ ...snapshot, rootRefused: true });
    else notify(snapshot);
  }
  async function readContext(
    c: Context,
    route: PretableRemoteRoute,
    start: number,
    end: number,
    root = false,
  ) {
    if (!active(c) || c.frozen || !c.session || !c.validator) return;
    let request: PretableRemoteRangeRequest;
    try {
      if (
        !Array.isArray(route) ||
        route.length > c.query.rowGroups.length ||
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start < 0 ||
        end <= start ||
        end - start > provider.capabilities.maxRangeSize
      )
        throw 0;
      // Reject non-scalar child keys before the validator snapshots their contents.
      if (route.length) canonicalRemoteRoute(route);
      const checked = c.validator.validateRequest({
        ...c.session,
        route,
        start,
        end,
      });
      if (!checked.ok) throw 0;
      request = checked.value;
    } catch {
      handleError(c, { code: "invalid-query" });
      return;
    }
    if (!active(c) || c.frozen) return;
    const key = rangeAddress(request.route, request.start, request.end),
      owner = ownerFor(c, key);
    if (!owns(c, key, owner)) return;
    c.requests.set(key, request);
    const incoming = incomingReservation(c, owner);
    let acceptance: ReturnType<typeof createAcceptanceDeadline> | undefined;
    const accepting = () =>
      acceptance?.current() ??
      (owns(c, key, owner) && !expired(c) && owns(c, key, owner));
    try {
      const response = await invoke(
        c,
        key,
        owner,
        "read",
        (signal) => provider.read(request, signal),
        root,
      );
      if (
        acceptRevocation(c, owner, response) ||
        !owns(c, key, owner) ||
        expired(c) ||
        !owns(c, key, owner)
      )
        return;
      if (response.ok)
        acceptance = createAcceptanceDeadline(
          owner.signal,
          deadlines.get(owner),
          () => owns(c, key, owner) && !expired(c) && owns(c, key, owner),
          () => {
            c.owners.delete(key);
            c.requests.delete(key);
            owner.abort();
            handleError(c, { code: "timeout" }, key, request);
          },
        );
      const process = async (budget = createPreparationBudget()) => {
        if (!accepting()) return;
        const answer = response.ok
          ? options.prepareResponse
            ? await c.validator!.acceptRangeCooperatively(
                request,
                response.value,
                owner.signal,
                accepting,
                budget,
                options.responseBytes,
                incoming.prepare,
              )
            : c.validator!.acceptRange(request, response.value, false)
          : response;
        if (!answer || !accepting()) return;
        if (
          "capacity" in answer &&
          (answer.capacity === "invalid-cost" ||
            answer.capacity === "metadata-capacity")
        ) {
          c.owners.delete(key);
          c.requests.delete(key);
          options.onCapacity?.(answer.capacity);
          notifyRefusal(root);
          return;
        }
        if (!answer.ok) {
          c.owners.delete(key);
          c.requests.delete(key);
          handleError(c, answer.error, key, request);
          return;
        }
        // Sort the immutable block once under its incoming metadata credit.
        // A rebase reuses the offsets. Abort drops them with the reservation.
        incoming.prepareRange(answer.value);
        let plan: RemoteAdmissionPlan | undefined;
        for (;;) {
          try {
            plan = await options.prepareAdmission?.({
              generation: c.generation,
              root: root,
              session: c.session!,
              value: answer.value,
              signal: owner.signal,
              current: accepting,
              budget,
              creditKey: incoming.key,
              ownedBytes:
                "ownedBytes" in answer
                  ? (answer.ownedBytes as number)
                  : undefined,
            });
          } catch {
            /* Composition reports its own admission diagnostic. */
          }
          if (!accepting()) {
            plan?.discard?.();
            return;
          }
          if (!options.prepareAdmission || plan?.commit()) break;
          if (plan?.retry?.()) {
            plan.discard?.();
            plan = undefined;
            continue;
          }
          c.owners.delete(key);
          c.requests.delete(key);
          notifyRefusal(root);
          return;
        }
        for (const r of plan?.evictions ?? [])
          evictRange(r.route, r.start, r.end, true);
        incoming.commitRange();
        c.owners.delete(key);
        c.requests.delete(key);
        if (root) {
          if (visibleValidator !== c.validator) visibleValidator?.dispose();
          visibleValidator = c.validator;
          visibleGeneration = c.generation;
          c.published = true;
          publish({
            state: "ready",
            generation,
            view: Object.freeze({
              session: c.session!,
              ranges: Object.freeze([answer.value]),
              summaries: Object.freeze([]),
            }),
          });
        } else {
          const errors = { ...snapshot.errors };
          delete errors[key];
          publish({
            state: "ready",
            generation,
            view: viewWith([
              ...(snapshot.view?.ranges ?? []).filter(
                (r) => rangeAddress(r.route, r.start, r.end) !== key,
              ),
              answer.value,
            ]),
            errors: Object.freeze(errors),
          });
        }
      };
      if (response.ok && options.prepareResponse)
        await options.prepareResponse(owner.signal, process);
      else await process();
    } finally {
      acceptance?.dispose();
      incoming.release();
      consumed(owner);
    }
  }
  function stageReplacement(
    queryInput: PretableRemoteQuery<TColumns>,
    reason: "query" | "refresh",
  ) {
    if (disposed) return;
    const startGeneration = ++generation;
    const stillStarting = () => !disposed && generation === startGeneration;
    const oldQuery = lastQuery;
    const previous = current;
    current = undefined;
    const cleanup = previous ? stop(previous) : () => {};
    try {
      reset(reason, undefined, startGeneration);
      if (!stillStarting()) return;
      const prepared = prepareRemoteQuery(queryInput, provider.capabilities);
      if (!stillStarting()) return;
      if (!prepared.ok) {
        // An invalid scope transition must not leave protected stale rows visible.
        let sameScope = false;
        try {
          const auth = Object.getOwnPropertyDescriptor(queryInput, "authScope");
          const source = Object.getOwnPropertyDescriptor(queryInput, "source");
          sameScope =
            !!oldQuery &&
            !!auth &&
            "value" in auth &&
            !!source &&
            "value" in source &&
            auth.value === oldQuery.authScope &&
            source.value === oldQuery.source;
        } catch {
          /* Invalid/proxied input has no trusted scope identity. */
        }
        if (!stillStarting()) return;
        if (!sameScope) {
          purge();
          lastQuery = undefined;
        }
        publish({
          state: visibleValidator && snapshot.view ? "stale" : "error",
          generation,
          ...(visibleValidator && snapshot.view ? { view: snapshot.view } : {}),
          error: prepared.error,
        });
        return;
      }
      const query = snapshotWire(queryInput);
      if (!stillStarting()) return;
      lastQuery = query;
      // A refused query can leave stale rows visible without a known scope.
      if (
        !oldQuery ||
        oldQuery.authScope !== query.authScope ||
        oldQuery.source !== query.source
      )
        purge();
      const c: Context = {
        generation: startGeneration,
        query,
        queryKey: prepared.queryKey,
        owners: new Map(),
        requests: new Map(),
        frozen: false,
        published: false,
        released: false,
      };
      current = c;
      publish({
        state: visibleValidator && snapshot.view ? "stale" : "loading",
        generation,
        ...(visibleValidator && snapshot.view ? { view: snapshot.view } : {}),
      });
      return { c, query, prepared };
    } finally {
      // The new or stale view must already be observable during release.
      cleanup();
    }
  }
  async function start(
    queryInput: PretableRemoteQuery<TColumns>,
    reason: "query" | "refresh",
  ) {
    const candidate = stageReplacement(queryInput, reason);
    if (!candidate || !active(candidate.c)) return;
    const { c, query, prepared } = candidate;
    const startGeneration = c.generation;
    if (options.prepareQuery) {
      let admitted = false;
      try {
        admitted = options.prepareQuery(startGeneration);
      } catch {
        /* Composition owns local diagnostic. */
      }
      if (!active(c)) return;
      if (!admitted) {
        current = undefined;
        lastQuery = undefined;
        notifyRefusal(true);
        return;
      }
      notify(snapshot);
      if (!active(c)) return;
    }
    const owner = ownerFor(c, "open");
    try {
      const response = await invoke(c, "open", owner, "open", (signal) =>
        (options.notifications ?? provider).open(
          query,
          prepared.queryKey,
          signal,
        ),
      );
      if (acceptRevocation(c, owner, response)) return;
      if (!owns(c, "open", owner)) {
        if (response.ok) {
          const abandoned = openBase(response.value, prepared.queryKey);
          if (abandoned.ok) release(abandoned.value);
        }
        return;
      }
      c.owners.delete("open");
      const answer = response.ok
        ? openBase(response.value, prepared.queryKey)
        : response;
      if (!answer.ok) {
        handleError(c, answer.error);
        return;
      }
      const accepted = answer.value;
      if (options.notifications && response.ok) {
        c.changes = position(response.value);
        if (!c.changes) {
          release(accepted);
          handleError(c, { code: "invalid-response" });
          return;
        }
      }
      if (options.prepareSession) {
        let admitted = false;
        try {
          admitted = options.prepareSession(accepted, c.generation, c.changes);
        } catch {
          /* Failed admission owns no session. */
        }
        if (!active(c) || !admitted) {
          release(answer.value);
          if (active(c)) notifyRefusal(true);
          return;
        }
      }
      c.session = accepted;
      c.validator = createResponseValidator(query, accepted);
      if (options.prepareSession) notify(snapshot);
      if (expired(c)) return;
      consumed(owner);
      await readContext(c, [], 0, rootRangeSize, true);
    } finally {
      consumed(owner);
    }
  }
  return {
    // A proof owns an independent validator. Installation contains no abort,
    // release or observer calls. Run the returned cleanup after facade publication.
    prepareLive(owner: number, proof: VerifiedLiveProof<TRow, TColumns>) {
      const previous = current;
      if (
        !previous?.published ||
        previous.frozen ||
        !active(previous) ||
        generation !== owner ||
        snapshot.state !== "ready"
      )
        return;
      const { changes, ...body } = proof.session;
      const session = Object.freeze(body);
      const next: Context = {
        generation: owner + 1,
        query: previous.query,
        queryKey: previous.queryKey,
        changes,
        session,
        validator: proof.validator,
        owners: new Map(),
        requests: new Map(),
        frozen: false,
        published: true,
        released: false,
      };
      const candidate: RemoteSessionSnapshot<TRow> = Object.freeze({
        state: "ready",
        generation: next.generation,
        view: Object.freeze({
          session,
          ranges: proof.ranges,
          summaries: proof.summaries,
        }),
      });
      return {
        snapshot: candidate,
        current: () => active(previous) && !previous.frozen,
        install() {
          const cleanup = stop(previous);
          visibleValidator?.dispose();
          current = next;
          generation = visibleGeneration = next.generation;
          visibleValidator = proof.validator;
          stage(candidate);
          return cleanup;
        },
      };
    },
    discardLive(base: PretableRemoteSession, response: unknown) {
      try {
        const field = Object.getOwnPropertyDescriptor(response, "session");
        if (!field || !("value" in field)) return;
        const decoded = openBase(field.value, base.queryKey);
        if (
          decoded.ok &&
          decoded.value.sessionId !== base.sessionId &&
          decoded.value.sessionId !== current?.session?.sessionId
        )
          release(decoded.value);
      } catch {
        // Even a discarded provider value may be hostile.
      }
    },
    watchedSession(): PretableRemoteWatchedSession | undefined {
      if (
        !current?.published ||
        current.frozen ||
        !current.changes ||
        !current.session
      )
        return;
      return Object.freeze({ ...current.session, changes: current.changes });
    },
    watchError(ownerGeneration: number, error: PretableRemoteError) {
      if (disposed) return;
      if (
        current?.generation === ownerGeneration &&
        current.published &&
        (!current.frozen || error.code === "unauthorized")
      )
        handleError(current, error);
      else if (
        error.code === "unauthorized" &&
        visibleGeneration === ownerGeneration
      )
        revokeVisible(ownerGeneration);
    },
    // An export outlives its original read context. Only an exact match
    // can revoke a rendered session, including a retiring stale view.
    revokeExportSession(session: PretableRemoteSession) {
      const visible = snapshot.view?.session;
      if (
        disposed ||
        !visible ||
        visibleGeneration === undefined ||
        session.sessionId !== visible.sessionId ||
        session.queryKey !== visible.queryKey ||
        session.resultToken !== visible.resultToken
      )
        return;
      if (current && current.generation === visibleGeneration) {
        handleError(current, { code: "unauthorized", scope: "session" });
      } else revokeVisible(visibleGeneration);
    },
    setQuery: (query: PretableRemoteQuery<TColumns>) => start(query, "query"),
    refresh: () =>
      lastQuery ? start(lastQuery, "refresh") : Promise.resolve(),
    read: (route: PretableRemoteRoute, start: number, end: number) =>
      current?.published
        ? readContext(current, route, start, end)
        : Promise.resolve(),
    async summary(scope: "filtered" | "all") {
      const c = current;
      if (!c?.published || !c.session || !c.validator || c.frozen) return;
      if (provider.capabilities.summaries[scope] !== "same-version") {
        if (expired(c)) return;
        handleError(c, { code: "unsupported-query" }, `summary:${scope}`);
        return;
      }
      const key = `summary:${scope}`,
        owner = ownerFor(c, key);
      if (!owns(c, key, owner)) return;
      const incoming = incomingReservation(c, owner);
      let acceptance: ReturnType<typeof createAcceptanceDeadline> | undefined;
      const accepting = () =>
        acceptance?.current() ??
        (owns(c, key, owner) && !expired(c) && owns(c, key, owner));
      try {
        const response = await invoke(c, key, owner, "summary", (signal) =>
          provider.summary(c.session!, scope, signal),
        );
        if (
          acceptRevocation(c, owner, response) ||
          !owns(c, key, owner) ||
          expired(c) ||
          !owns(c, key, owner)
        )
          return;
        if (response.ok)
          acceptance = createAcceptanceDeadline(
            owner.signal,
            deadlines.get(owner),
            () => owns(c, key, owner) && !expired(c) && owns(c, key, owner),
            () => {
              c.owners.delete(key);
              owner.abort();
              handleError(c, { code: "timeout" }, key);
            },
          );
        const process = async (budget = createPreparationBudget()) => {
          if (!accepting()) return;
          const answer = response.ok
            ? options.prepareResponse
              ? await c.validator!.acceptSummaryCooperatively(
                  scope,
                  response.value,
                  owner.signal,
                  accepting,
                  budget,
                  options.responseBytes,
                  incoming.prepare,
                )
              : c.validator!.acceptSummary(scope, response.value, false)
            : response;
          if (!answer || !accepting()) return;
          if (
            "capacity" in answer &&
            (answer.capacity === "invalid-cost" ||
              answer.capacity === "metadata-capacity")
          ) {
            c.owners.delete(key);
            options.onCapacity?.(answer.capacity);
            notify(snapshot);
            return;
          }
          if (!answer.ok) {
            c.owners.delete(key);
            handleError(c, answer.error, key);
            return;
          }
          let plan: RemoteAdmissionPlan | undefined;
          for (;;) {
            try {
              plan = await options.prepareAdmission?.({
                generation: c.generation,
                root: false,
                session: c.session!,
                value: answer.value,
                signal: owner.signal,
                current: accepting,
                budget,
                creditKey: incoming.key,
                ownedBytes:
                  "ownedBytes" in answer
                    ? (answer.ownedBytes as number)
                    : undefined,
              });
            } catch {
              /* Composition reports its own admission diagnostic. */
            }
            if (!accepting()) {
              plan?.discard?.();
              return;
            }
            if (!options.prepareAdmission || plan?.commit()) break;
            if (plan?.retry?.()) {
              plan.discard?.();
              plan = undefined;
              continue;
            }
            c.owners.delete(key);
            notify(snapshot);
            return;
          }
          for (const r of plan?.evictions ?? [])
            evictRange(r.route, r.start, r.end, true);
          c.validator!.commitSummary(answer.value);
          c.owners.delete(key);
          const errors = { ...snapshot.errors };
          delete errors[key];
          publish({
            state: "ready",
            generation,
            view: viewWith(snapshot.view!.ranges, [
              ...snapshot.view!.summaries.filter((s) => s.scope !== scope),
              answer.value,
            ]),
            errors: Object.freeze(errors),
          });
        };
        if (response.ok && options.prepareResponse)
          await options.prepareResponse(owner.signal, process);
        else await process();
      } finally {
        acceptance?.dispose();
        incoming.release();
        consumed(owner);
      }
    },
    getSnapshot() {
      return snapshot;
    },
    /** Explicit command for scheduler deadline ticks; never opens a replacement. */
    checkExpiry() {
      if (current && !current.frozen) expired(current);
    },
    subscribe(listener: () => void) {
      if (!disposed) listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Composition-only synchronous bookkeeping; no notification between participants. */
    retainTopology(
      nodes: readonly {
        readonly route: PretableRemoteRoute;
        readonly childCount: number;
        readonly ordinal?: number;
      }[],
      lookup?: ReadonlyMap<string, { readonly childCount: number }>,
    ) {
      visibleTopology = nodes;
      visibleValidator?.retainTopology(nodes, lookup);
    },
    cancelReadsExcept(keys: ReadonlySet<string>) {
      const c = current;
      // Bootstrap is session ownership, not viewport ownership. Only stop()
      // (query replacement, expiry/revocation or disposal) may cancel its root.
      if (!c?.published) return;
      const cancelled: AbortController[] = [];
      for (const [key] of c.requests) {
        if (keys.has(key)) continue;
        const owner = c.owners.get(key);
        if (owner) {
          cancelled.push(owner);
          consumed(owner);
        }
        c.owners.delete(key);
        c.requests.delete(key);
      }
      const errors = Object.fromEntries(
        Object.entries(snapshot.errors ?? {}).filter(
          ([key]) => keys.has(key) || key.startsWith("summary:"),
        ),
      );
      stage({ ...snapshot, errors: Object.freeze(errors) });
      for (const owner of cancelled) owner.abort();
    },
    /** Task7 eviction must release published payload and its evidence together. */
    evictRange,
    evictSummary(scope: "filtered" | "all") {
      if (!snapshot.view) return;
      visibleValidator?.releaseSummary(scope);
      const errors = { ...snapshot.errors };
      delete errors[`summary:${scope}`];
      publish({
        ...snapshot,
        view: viewWith(
          snapshot.view.ranges,
          snapshot.view.summaries.filter((s) => s.scope !== scope),
        ),
        errors: Object.freeze(errors),
      });
    },
    retention() {
      const a = visibleValidator?.retention() ?? {
        nodes: 0,
        counts: 0,
        summaries: 0,
      };
      const b =
        current?.validator && current.validator !== visibleValidator
          ? current.validator.retention()
          : { nodes: 0, counts: 0, summaries: 0 };
      return {
        views: snapshot.view ? 1 : 0,
        nodes: a.nodes + b.nodes,
        counts: a.counts + b.counts,
        summaries: a.summaries + b.summaries,
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      generation++;
      const previous = current;
      current = undefined;
      const cleanup = previous ? stop(previous) : () => {};
      lastQuery = undefined;
      purge();
      const next = stage({ state: "disposed", generation });
      cleanup();
      reset("dispose");
      notify(next);
      listeners.clear();
    },
  };
}
