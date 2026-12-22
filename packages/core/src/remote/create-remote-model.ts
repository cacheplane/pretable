import { createViewportReads } from "./viewport-reads";
import { createNotificationWatch } from "./notification-watch";
import { wireBytesSteps } from "./wire-cost";
import {
  createPreparationQueue,
  prepareCooperatively,
} from "./cooperative-work";
import {
  createRemoteSessionController,
  type RemoteInvocation,
} from "./session";
import { createExportController } from "./export-controller";
import { createRemoteScheduler } from "./scheduler";
import { ModelRetention, wireBytes } from "./model-retention";
import {
  alignedModelBlock,
  createModelView,
  ModelViewCache,
  type ModelBlock,
} from "./model-view";
import {
  canonicalRemoteRoute,
  prepareRemoteQuery,
  remoteGroupId,
} from "./query";
import { rangeAddress, snapshotWire } from "./validate-response";
import type { CacheRecord } from "./cache";
import type {
  PretableRemoteModel,
  PretableRemoteModelOptions,
  PretableRemoteViewport,
} from "./model-types";
import type {
  PretableRemoteProvider,
  PretableRemoteNotificationStatus,
  PretableRemoteQuery,
  PretableRemoteResult,
  PretableRemoteSession,
} from "./types";

/** Creates an explicitly owned headless server read model. Construction and all
 * synchronous reads are inert; call setQuery and declare viewport demand.
 * Provider transports must enforce decoded response limits independently.
 * @public */
export function createRemoteModel<TRow extends object, TColumns>(
  provider: PretableRemoteProvider<TRow, TColumns>,
  options: PretableRemoteModelOptions = {},
): PretableRemoteModel<TRow, TColumns> {
  const feed = options.notifications ? provider.notifications : undefined;
  if (
    options.notifications &&
    (typeof feed?.watch !== "function" || typeof feed.open !== "function")
  )
    throw new TypeError("Remote notifications are unsupported");
  const blockSize =
    options.blockSize ?? Math.min(100, provider.capabilities.maxRangeSize);
  if (
    !Number.isSafeInteger(blockSize) ||
    blockSize < 1 ||
    blockSize > Math.min(1000, provider.capabilities.maxRangeSize)
  )
    throw new RangeError("Invalid remote block size");
  let projectionRevision = 0;
  const retention = new ModelRetention<TRow>(options);
  const listeners = new Set<() => void>();
  const listenerKeys = new Map<() => void, string>();
  let listenerSequence = 0;
  const reads = createViewportReads((key) => {
    const block = wanted.get(key)!;
    return sessionController.read(block.route, block.start, block.end);
  }, publish);
  const { pending } = reads;
  const summaryPending = new Map<string, Promise<void>>();
  const refusedSummaries = new Set<"filtered" | "all">();
  const requests = new Map<string, { physical: number; callerDone: boolean }>();
  let invalidateExport = false;
  let queryRejected = false;
  let disposed = false,
    command = 0;
  let query: PretableRemoteQuery<TColumns> | undefined,
    viewQuery: PretableRemoteQuery<TColumns> | undefined,
    queryKey: string | undefined;
  let viewport: PretableRemoteViewport | undefined;
  // Fixed-size refusal identity, never the unadmitted route/key candidate map.
  let refusedViewport: PretableRemoteViewport | undefined;
  let pendingViewport:
    | { readonly generation: number; readonly viewport: PretableRemoteViewport }
    | undefined;
  let scheduledViewport: typeof pendingViewport;
  function clearPendingViewport() {
    pendingViewport = undefined;
    scheduledViewport = undefined;
    retention.dropGlobal("viewport-intent");
  }
  let focusedKey: string | undefined;
  let wanted = new Map<string, ModelBlock>();
  function clearViewportReads() {
    reads.retain();
    wanted.clear();
    focusedKey = undefined;
  }
  const requestKey = (op: RemoteInvocation) =>
    JSON.stringify(["request", op.generation, op.kind, op.key, op.ownership]);
  function finishRequest(key: string) {
    const request = requests.get(key);
    if (!request || request.physical || !request.callerDone) return;
    requests.delete(key);
    retention.dropGlobal(key);
    scheduler.wake();
  }
  let preparationLease: object | undefined;
  let physicalLeases = 0;
  function releasePreparationLease() {
    if (preparationLease) retention.cache.releaseIngress(preparationLease);
    preparationLease = undefined;
  }
  const scheduler = createRemoteScheduler({
    acquire(op) {
      if (physicalLeases >= 4) return;
      // Reserve the one serialized owned-copy workspace before any raw body
      // can consume its credit. Scheduler concurrency is an upper bound.
      preparationLease ??= retention.cache.reserveIngress(
        retention.cache.limits.responseBytes,
      );
      if (!preparationLease) {
        if (!physicalLeases) {
          retention.capacity = "metadata-capacity";
          return false;
        }
        return;
      }
      const lease = retention.cache.reserveIngress(
        retention.cache.limits.responseBytes,
      );
      if (!lease) {
        if (!physicalLeases) {
          releasePreparationLease();
          retention.capacity = "metadata-capacity";
          return false;
        }
        return;
      }
      physicalLeases++;
      const key = requestKey(op),
        request = requests.get(key);
      if (request) request.physical++;
      return () => {
        retention.cache.releaseIngress(lease);
        if (--physicalLeases === 0) releasePreparationLease();
        if (request) request.physical--;
        finishRequest(key);
      };
    },
  });
  function apply(plan: ReturnType<ModelRetention<TRow>["prepare"]>) {
    if (!plan || !plan.commit()) return false;
    for (const r of plan.evictions)
      sessionController.evictRange(r.route, r.start, r.end, true);
    sessionController.retainTopology(
      [...retention.groups.values()],
      retention.groups,
    );
    return true;
  }
  const sessionController = createRemoteSessionController(provider, {
    notifications: feed,
    onRetiredDenial: clearMatchingExport,
    prepareResponse: createPreparationQueue(),
    responseBytes: retention.cache.limits.responseBytes,
    reserveAdmission: (input) =>
      retention.reserveIncomingSteps(
        input.generation,
        input.value,
        input.ownedBytes,
      ),
    onCapacity: (reason) => {
      retention.capacity = reason;
    },
    rootRangeSize: blockSize,
    now: options.now,
    onReset(event) {
      // Measurement IDs do not encode branch membership. A range denial
      // invalidates derived identities but retains unrelated authorized rows.
      if (
        event.reason === "session-unauthorized" ||
        event.reason === "range-unauthorized" ||
        event.reason === "consistency"
      )
        retention.cache.views.revokeIdentities();
      if (event.reason === "range-unauthorized" && event.range) {
        refusedSummaries.clear();
        const range = event.range;
        const denied = [...retention.groups.values()].filter(
          (group) =>
            canonicalRemoteRoute(group.route.slice(0, -1)) ===
              canonicalRemoteRoute(range.route) &&
            group.ordinal >= range.start &&
            group.ordinal < range.end,
        );
        // The session cancels issued reads. Retire unstarted descendants too.
        const deniedBranch = (route: ModelBlock["route"]) =>
          denied.some(
            (parent) =>
              canonicalRemoteRoute(route.slice(0, parent.route.length)) ===
              canonicalRemoteRoute(parent.route),
          );
        for (const [key, block] of wanted) {
          if (deniedBranch(block.route)) wanted.delete(key);
        }
        reads.retain(wanted);
        if (focusedKey && !wanted.has(focusedKey)) focusedKey = undefined;
        const affected = [...retention.groups.values()].filter((group) =>
          deniedBranch(group.route),
        );
        const expanded = new Set(retention.expanded);
        const drops: { scope: number; key: string }[] = [];
        for (const group of affected) {
          expanded.delete(group.id);
          drops.push({ scope: -1, key: `expanded:${group.id}` });
        }
        const state = sessionController.getSnapshot();
        const retained = new Set(
          state.view?.ranges.map((r) =>
            rangeAddress(r.route, r.start, r.end),
          ) ?? [],
        );
        for (const r of retention.ranges())
          if (!retained.has(rangeAddress(r.route, r.start, r.end)))
            drops.push({
              scope: retention.visible,
              key: rangeAddress(r.route, r.start, r.end),
            });
        for (const scope of ["filtered", "all"])
          drops.push({ scope: retention.visible, key: `summary:${scope}` });
        apply(retention.prepare({ drops, expanded }));
      }
      if (
        event.reason === "session-unauthorized" ||
        event.reason === "consistency"
      ) {
        retention.close(event.generation);
        retention.clearIntent();
        clearViewportReads();
        summaryPending.clear();
        refusedSummaries.clear();
        // A retiring denial must not discard demand for a newer staged root.
        if (pendingViewport?.generation === event.generation)
          clearPendingViewport();
      }
      if (
        event.reason === "session-unauthorized" ||
        event.reason === "range-unauthorized"
      )
        invalidateExport = true;
    },
    prepareQuery(generation) {
      if (!query || !queryKey || !retention.begin(generation)) {
        query = undefined;
        queryKey = undefined;
        return false;
      }
      const plan = retention.prepare({
        additions: [
          {
            scope: generation,
            key: "query",
            kind: "external",
            value: query,
            metadataBytes: wireBytes(query) * 2 + 4 * queryKey.length,
          },
          {
            scope: -1,
            key: "configuration",
            kind: "external",
            value: query,
            metadataBytes: wireBytes(query) * 2 + 4 * queryKey.length,
          },
        ],
      });
      const admitted = apply(plan);
      if (!admitted) {
        query = undefined;
        queryKey = undefined;
      }
      return admitted;
    },
    prepareSession(session, generation, changes) {
      const epoch = retention.cache.currentEpoch;
      const record: CacheRecord = {
        scope: generation,
        key: "session",
        kind: "external",
        value: session,
        metadataBytes:
          wireBytes(session) * 2 + (changes ? wireBytes(changes) : 0),
      };
      return apply(
        retention.prepare({ additions: [record], expectedEpoch: epoch }),
      );
    },
    async prepareAdmission(input) {
      let estimatedBytes = options.estimateResponseBytes
        ? undefined
        : input.ownedBytes;
      if (!options.estimateResponseBytes && estimatedBytes === undefined) {
        const cost = await prepareCooperatively(
          wireBytesSteps(input.value),
          input.signal,
          input.current,
          input.budget,
        );
        if (!cost.ok || !input.current()) return;
        estimatedBytes = cost.value;
      }
      const epoch = retention.cache.currentEpoch;
      const expectedCommand = command;
      const refuseSummary = () => {
        if (!disposed && input.current() && "scope" in input.value)
          refusedSummaries.add(input.value.scope);
      };
      let record: CacheRecord;
      try {
        record = retention.responseRecord(
          input.generation,
          input.value,
          input.root ||
            (!("scope" in input.value) &&
              wanted.has(
                rangeAddress(
                  input.value.route,
                  input.value.start,
                  input.value.end,
                ),
              )),
          estimatedBytes,
        );
      } catch {
        if (expectedCommand === command && !disposed)
          retention.capacity = "invalid-cost";
        refuseSummary();
        return;
      }
      if (disposed || command !== expectedCommand) return;
      if (retention.cache.currentEpoch !== epoch) {
        retention.capacity = "stale-plan";
        refuseSummary();
        return;
      }
      // Rebase the same owned response when unrelated metadata invalidates only
      // its candidate workspace. The operation deadline bounds retries; no
      // historical candidate or extra provider request is retained.
      while (!disposed && input.current()) {
        const attemptEpoch = retention.cache.currentEpoch;
        const staged = await prepareCooperatively(
          retention.prepareSteps({
            additions: [record],
            drops: input.creditKey
              ? [{ scope: -1, key: input.creditKey }]
              : undefined,
            root: input.root,
            expectedEpoch: attemptEpoch,
          }),
          input.signal,
          input.current,
          input.budget,
        );
        if (!staged.ok) return;
        const plan = staged.value;
        try {
          if (!input.current()) {
            plan?.discard();
            return;
          }
        } catch (error) {
          plan?.discard();
          throw error;
        }
        if (!plan) {
          if (retention.cache.currentEpoch !== attemptEpoch) continue;
          refuseSummary();
          return;
        }
        try {
          const indexed = await prepareCooperatively(
            plan.indexSteps(input.session.rootCount),
            input.signal,
            input.current,
            input.budget,
          );
          if (!indexed.ok || !input.current()) {
            plan.discard();
            return;
          }
          // Keep the final preparation slice out of the atomic publication
          // task. The shared budget then also accounts for commit/cleanup before
          // the next success job decides whether it must yield.
          input.budget.remaining = 0;
          const boundary = await prepareCooperatively(
            (function* () {
              yield;
            })(),
            input.signal,
            input.current,
            input.budget,
          );
          if (!boundary.ok || !input.current()) {
            plan.discard();
            return;
          }
          if (!indexed.value || retention.cache.currentEpoch !== attemptEpoch) {
            plan.discard();
            continue;
          }
        } catch {
          plan.discard();
          if (input.current() && retention.cache.currentEpoch !== attemptEpoch)
            continue;
          if (input.current()) retention.capacity = "intent-capacity";
          refuseSummary();
          return;
        }
        return {
          evictions: plan.evictions,
          discard: () => plan.discard(),
          retry: () =>
            input.current() && retention.cache.currentEpoch !== attemptEpoch,
          commit: () => {
            if (disposed || !input.current() || !plan.commit()) return false;
            if (input.root) viewQuery = query;
            if ("scope" in input.value)
              refusedSummaries.delete(input.value.scope);
            return true;
          },
        };
      }
    },

    async invoke<T>(
      operation: RemoteInvocation,
      run: (
        signal?: import("./types").PretableRemoteSignal,
      ) => Promise<PretableRemoteResult<T>>,
    ): Promise<PretableRemoteResult<T>> {
      if (
        retention.cache.limits.ingressBytes <
        2 * retention.cache.limits.responseBytes
      ) {
        retention.capacity = "minimum-visible-too-large";
        return { ok: false, error: { code: "cancelled" } };
      }
      const key = requestKey(operation);
      const record: CacheRecord = {
        scope: -1,
        key,
        kind: "external",
        value: undefined,
        metadataBytes:
          256 +
          4 * operation.key.length +
          (operation.retainedMetadataBytes ?? 0),
      };
      const plan = retention.prepare({ additions: [record] });
      if (!apply(plan)) return { ok: false, error: { code: "cancelled" } };
      const request = { physical: 0, callerDone: false };
      requests.set(key, request);
      try {
        if (plan?.evictions.length) publish();
        if (disposed || operation.signal.aborted)
          return { ok: false, error: { code: "cancelled" } };
        return await scheduler.schedule(
          {
            ...operation,
            priority:
              operation.kind === "read" && operation.key === focusedKey
                ? "focused"
                : undefined,
            scope:
              operation.kind === "read" && !operation.root
                ? "viewport"
                : undefined,
          },
          run,
        );
      } finally {
        request.callerDone = true;
        finishRequest(key);
      }
    },
  });
  const viewCache = new ModelViewCache<TRow>();
  let snapshot = createModelView(
    sessionController.getSnapshot(),
    retention,
    viewQuery,
    provider.capabilities,
    new Set(),
    new Set(),
    blockSize,
    viewCache,
  );
  let watchGeneration: number | undefined;
  let feedStatus: PretableRemoteNotificationStatus = "off";
  const watcher =
    feed &&
    createNotificationWatch(
      (request) => feed.watch(request),
      (status) => {
        if (disposed || watchGeneration === undefined || feedStatus === status)
          return;
        feedStatus = status;
        notify();
      },
      sessionController.checkExpiry,
    );
  function syncWatch() {
    if (!watcher) return;
    if (snapshot.status.state !== "ready") {
      watchGeneration = undefined;
      feedStatus =
        (snapshot.status.state === "stale" ||
          snapshot.status.state === "loading") &&
        snapshot.refreshState === "available"
          ? "refresh-required"
          : "off";
      watcher.stop();
      return;
    }
    if (watchGeneration === snapshot.generation) return;
    const generation = (watchGeneration = snapshot.generation);
    const session = sessionController.watchedSession();
    feedStatus = "refresh-required";
    if (!session) return;
    // Leave enough ingress for at least one data read and its owned copy.
    // A retiring attempt can outlive its view, so its charge is independent.
    const cache = retention.cache;
    const { ingressBytes, responseBytes } = cache.limits;
    if (ingressBytes < 2 * responseBytes + 1024) return;
    const lease = cache.reserveIngress(1024);
    if (!lease) return;
    const key = "watch:" + generation;
    const previousCapacity = retention.capacity;
    const plan = retention.prepare({
      additions: [
        {
          scope: -1,
          kind: "external",
          key,
          value: undefined,
          metadataBytes: 4096 + wireBytes(session),
        },
      ],
    });
    retention.capacity = previousCapacity;
    if (!plan || plan.evictions.length || !plan.commit()) {
      plan?.discard();
      cache.releaseIngress(lease);
      return;
    }
    feedStatus = "checking";
    watcher.start(
      session,
      (error) => {
        sessionController.watchError(generation, error);
        if (error.code === "unauthorized") clearMatchingExport(session);
      },
      () => {
        cache.releaseIngress(lease);
        retention.dropGlobal(key);
        scheduler.wake();
      },
    );
  }
  const exportController =
    options.exportAdapter &&
    createExportController(
      options.exportAdapter,
      () => {
        const state = sessionController.getSnapshot();
        return !disposed &&
          !queryRejected &&
          state.state === "ready" &&
          snapshot.status.state === "ready" &&
          snapshot.generation === state.generation &&
          snapshot.status.session.queryKey === queryKey
          ? snapshot.status.session
          : undefined;
      },
      options.now ?? Date.now,
      (session) => {
        sessionController.revokeExportSession(session);
        clearMatchingExport(session);
      },
    );
  // A retired result can still own a CSV after the next view is accepted.
  // Apply session revocation first so its visible state clears atomically.
  function clearMatchingExport(denied: PretableRemoteSession) {
    const captured = exportController?.handle.getSnapshot().request?.session;
    if (
      captured &&
      captured.sessionId === denied.sessionId &&
      captured.queryKey === denied.queryKey &&
      captured.resultToken === denied.resultToken
    )
      exportController?.clear();
  }
  function publish() {
    if (disposed) return;
    sessionController.retainTopology(
      [...retention.groups.values()],
      retention.groups,
    );
    snapshot = createModelView(
      sessionController.getSnapshot(),
      retention,
      viewQuery,
      provider.capabilities,
      new Set(pending.keys()),
      new Set(summaryPending.keys()),
      blockSize,
      viewCache,
      !!query && !queryRejected,
      projectionRevision,
    );
    const visible = snapshot;
    // Feed abort may synchronously trigger download. Stage the grid and
    // export snapshots first, then retire the feed before notifying observers.
    const clearExport = invalidateExport && exportController;
    invalidateExport = false;
    if (clearExport) clearExport.clear(syncWatch);
    else syncWatch();
    if (visible === snapshot) notify();
  }
  function notify() {
    const expected = snapshot;
    const expectedFeed = feedStatus;
    for (const listener of [...listeners]) {
      if (disposed || snapshot !== expected || feedStatus !== expectedFeed)
        break;
      if (listeners.has(listener)) {
        try {
          listener();
        } catch {
          /* Observer isolation. */
        }
      }
    }
  }
  sessionController.subscribe(() => {
    const state = sessionController.getSnapshot();
    // Revocation can remove an entire branch atomically inside the session.
    if (state.view) {
      const retained = new Set(
        state.view.ranges.map((r) => rangeAddress(r.route, r.start, r.end)),
      );
      const drops = retention
        .ranges()
        .filter((r) => !retained.has(rangeAddress(r.route, r.start, r.end)))
        .map((r) => ({
          scope: retention.visible,
          key: rangeAddress(r.route, r.start, r.end),
        }));
      if (drops.length) apply(retention.prepare({ drops }));
    } else if (state.state === "error") retention.clearBodies();
    publish();
    const intent = pendingViewport;
    if (
      intent &&
      scheduledViewport !== intent &&
      state.state === "ready" &&
      state.generation === intent.generation &&
      retention.visible === state.generation
    ) {
      scheduledViewport = intent;
      // The admitted intent and accepted generation are ownership. A no-op
      // query or refused demand does not supersede either. Release the marker
      // on real invalidation so a still-owned intent can be re-evaluated later.
      void Promise.resolve().then(() => {
        if (
          disposed ||
          pendingViewport !== intent ||
          snapshot.status.state !== "ready" ||
          snapshot.generation !== intent.generation
        ) {
          if (scheduledViewport === intent) scheduledViewport = undefined;
          return;
        }
        // One automatic attempt per intent. A capacity refusal remains explicit
        // until Retry/new demand, rather than looping on later notifications.
        void demandViewport(intent.viewport, true, true);
      });
    }
  });
  async function setQuery(input: PretableRemoteQuery<TColumns>, force = false) {
    if (disposed) return;
    const expected = ++command;
    const prepared = prepareRemoteQuery(input, provider.capabilities);
    if (disposed || command !== expected) return;
    if (!prepared.ok) {
      queryRejected = true;
      let sameScope = false;
      try {
        const source = Object.getOwnPropertyDescriptor(input, "source"),
          auth = Object.getOwnPropertyDescriptor(input, "authScope");
        sameScope =
          !!query &&
          !!source &&
          "value" in source &&
          !!auth &&
          "value" in auth &&
          source.value === query.source &&
          auth.value === query.authScope;
      } catch {
        /* Invalid input cannot establish an authorized scope. */
      }
      if (!sameScope) {
        retention.cache.views.revokeIdentities();
        retention.clearBodies();
        retention.clearIntent();
        viewQuery = undefined;
        query = undefined;
        queryKey = undefined;
        retention.dropGlobal("configuration");
        invalidateExport = true;
      }
      clearViewportReads();
      summaryPending.clear();
      refusedSummaries.clear();
      clearPendingViewport();
      viewport = undefined;
      refusedViewport = undefined;
      retention.dropGlobal("viewport");
      await sessionController.setQuery(input);
      return;
    }
    if (!force && !queryRejected && prepared.queryKey === queryKey) return;
    queryRejected = false;
    const next = snapshotWire(input);
    if (disposed || command !== expected) return;
    const scopeChanged =
      !query ||
      query.source !== next.source ||
      query.authScope !== next.authScope;
    if (scopeChanged) {
      retention.cache.views.revokeIdentities();
      retention.clearBodies();
      retention.clearIntent();
      viewQuery = undefined;
    }
    retention.dropGlobal("viewport");
    retention.dropGlobal("configuration");
    query = next;
    queryKey = prepared.queryKey;
    clearViewportReads();
    summaryPending.clear();
    refusedSummaries.clear();
    clearPendingViewport();
    viewport = undefined;
    refusedViewport = undefined;
    retention.capacity = undefined;
    if (scopeChanged) {
      invalidateExport = true;
    }
    await sessionController.setQuery(next);
  }
  async function demandViewport(
    next: PretableRemoteViewport,
    force = false,
    replay = false,
  ) {
    if (disposed) return;
    if (
      !Number.isSafeInteger(next.start) ||
      !Number.isSafeInteger(next.end) ||
      next.start < 0 ||
      next.end < next.start ||
      (next.focusIndex !== undefined &&
        (!Number.isSafeInteger(next.focusIndex) ||
          next.focusIndex < next.start ||
          next.focusIndex >= next.end))
    )
      throw new RangeError("Invalid viewport");
    const expectedCommand = command;
    if (
      !force &&
      refusedViewport?.start === next.start &&
      refusedViewport.end === next.end
    )
      return;
    const changed =
      force ||
      !viewport ||
      viewport.start !== next.start ||
      viewport.end !== next.end;
    if (!changed && viewport?.focusIndex === next.focusIndex) {
      await Promise.all(pending.values());
      return;
    }
    const requestedViewport = Object.freeze({
      start: next.start,
      end: next.end,
      focusIndex: next.focusIndex,
    });
    const refuseViewport = () => {
      if (!replay || !refusedViewport) refusedViewport = requestedViewport;
      publish();
    };
    if (next.end - next.start > blockSize * 64) {
      retention.capacity = "minimum-visible-too-large";
      refuseViewport();
      return;
    }
    if (snapshot.status.state !== "ready") {
      const intent = {
        generation: snapshot.generation,
        viewport: requestedViewport,
      };
      const plan = retention.prepare({
        additions: [
          {
            scope: -1,
            key: "viewport-intent",
            kind: "external",
            value: undefined,
            metadataBytes: 128,
          },
        ],
      });
      if (!apply(plan)) {
        refuseViewport();
        return;
      }
      pendingViewport = Object.freeze(intent);
      scheduledViewport = undefined;
      publish();
      return;
    }
    if (changed && !replay) retention.capacity = undefined;
    const index = snapshot.displayCount
      ? retention.index(snapshot.rootCount)
      : undefined;
    const demands = new Map<string, ModelBlock>();
    function blockAt(rank: number) {
      const address = index!.spanAt(rank)!;
      const route =
        address.parent === null
          ? []
          : retention.groups.get(address.parent)!.route;
      const block = alignedModelBlock(route, address.ordinal, blockSize);
      return {
        key: rangeAddress(route, block.start, block.end),
        block,
        address,
      };
    }
    const focus =
      next.focusIndex !== undefined && index && next.focusIndex < index.rowCount
        ? blockAt(next.focusIndex)
        : undefined;
    function prioritize() {
      focusedKey = focus?.key;
      scheduler.replaceDemand(
        "viewport",
        [...wanted.keys()].map((key) => ({
          generation: snapshot.generation,
          kind: "read",
          key,
          priority: key === focus?.key ? "focused" : "visible",
        })),
      );
    }
    // Moving focus within the same bounds only reprioritizes existing work.
    // In particular, it must not turn previously failed blocks into new reads.
    if (!changed) {
      viewport = requestedViewport;
      prioritize();
      reads.dispatch(wanted.size, focusedKey);
      await Promise.all(pending.values());
      return;
    }
    // Scheduling can dispatch synchronously, so insert the target first.
    if (focus) demands.set(focus.key, focus.block);
    for (
      let rank = next.start;
      index && rank < Math.min(next.end, index.rowCount);
    ) {
      const { key, block, address } = blockAt(rank);
      if (!demands.has(key)) demands.set(key, block);
      rank += Math.min(block.end - address.ordinal, address.end - rank);
      if (demands.size > 64) {
        retention.capacity = "minimum-visible-too-large";
        refuseViewport();
        return;
      }
    }
    const metadata = {
      scope: -1,
      key: "viewport",
      kind: "external" as const,
      value: undefined,
      metadataBytes:
        wireBytes([...demands.values()]) * 2 +
        [...demands.keys()].reduce((bytes, key) => bytes + 8 * key.length, 0),
    };
    const plan = retention.prepare({
      additions: [metadata],
      drops: [{ scope: -1, key: "viewport-intent" }],
      protectedRanges: new Set(demands.keys()),
    });
    if (!apply(plan)) {
      refuseViewport();
      return;
    }
    viewport = requestedViewport;
    pendingViewport = undefined;
    scheduledViewport = undefined;
    if (!replay) refusedViewport = undefined;
    wanted = demands;
    reads.retain(demands);
    sessionController.cancelReadsExcept(new Set(demands.keys()));
    if (disposed || wanted !== demands || expectedCommand !== command) return;
    prioritize();
    for (const key of demands.keys()) {
      if (!retention.cache.get(retention.visible, key)) reads.stage(key);
    }
    const completion = Promise.all(pending.values());
    reads.dispatch(demands.size, focusedKey);
    if (!disposed && wanted === demands) publish();
    await completion;
  }
  function setExpanded(id: string, expanded: boolean) {
    if (disposed || typeof id !== "string" || !id) return false;
    if (retention.expanded.has(id) === expanded) return true;
    const expectedCommand = command;
    const next = new Set(retention.expanded);
    if (expanded) next.add(id);
    else next.delete(id);
    const key = `expanded:${id}`;
    const plan = retention.prepare({
      expanded: next,
      additions: expanded
        ? [
            {
              scope: -1,
              key,
              kind: "expansion",
              value: id,
              metadataBytes: 64 + 4 * id.length,
            },
          ]
        : [],
      drops: expanded ? [] : [{ scope: -1, key }],
    });
    if (!plan) {
      publish();
      return false;
    }
    try {
      if (snapshot.displayCount) plan.index(snapshot.rootCount);
    } catch {
      retention.capacity = "intent-capacity";
      plan.discard();
      publish();
      return false;
    }
    if (!apply(plan)) return false;
    projectionRevision++;
    const index = snapshot.displayCount
      ? retention.index(snapshot.rootCount)
      : undefined;
    const reachable = new Set(
      [...wanted]
        .filter(
          ([, block]) =>
            !block.route.length ||
            index?.rank(remoteGroupId(block.route), 0) !== undefined,
        )
        .map(([key]) => key),
    );
    sessionController.cancelReadsExcept(reachable);
    if (disposed || expectedCommand !== command) return true;
    reads.retain(reachable);
    viewport = undefined;
    refusedViewport = undefined;
    publish();
    return true;
  }
  async function requestSummary(scope: "filtered" | "all") {
    if (disposed || provider.capabilities.summaries[scope] !== "same-version")
      return;
    if (summaryPending.has(scope)) {
      await summaryPending.get(scope);
      return;
    }
    if (snapshot.getSummary(scope).state === "ready") return;
    const generation = snapshot.generation;
    const expectedCommand = command;
    const promise = sessionController.summary(scope);
    if (disposed || expectedCommand !== command) {
      await promise;
      return;
    }
    summaryPending.set(scope, promise);
    publish();
    try {
      await promise;
    } finally {
      if (
        !disposed &&
        snapshot.generation === generation &&
        summaryPending.get(scope) === promise
      ) {
        summaryPending.delete(scope);
        publish();
      }
    }
  }
  return {
    ...(exportController && { exportJob: exportController.handle }),
    getSnapshot: () => snapshot,
    getNotificationStatus: () => feedStatus,
    getStatus: () => snapshot.status,
    getSlot: (index) => snapshot.readSlot(index),
    readSlot: (index) => snapshot.readSlot(index),
    subscribe(listener) {
      if (disposed) return () => {};
      if (!listeners.has(listener)) {
        const key = `listener:${++listenerSequence}`;
        if (listeners.size >= 256)
          throw new RangeError("Remote subscription capacity");
        const plan = retention.prepare({
          additions: [
            {
              scope: -1,
              key,
              kind: "external",
              value: undefined,
              metadataBytes: 128,
            },
          ],
        });
        if (!apply(plan)) throw new RangeError("Remote subscription capacity");
        listeners.add(listener);
        listenerKeys.set(listener, key);
        if (plan?.evictions.length) publish();
      }
      return () => {
        listeners.delete(listener);
        const key = listenerKeys.get(listener);
        if (key) retention.dropGlobal(key);
        listenerKeys.delete(listener);
        scheduler.wake();
      };
    },
    setQuery,
    refresh: () => (query ? setQuery(query, true) : Promise.resolve()),
    demandViewport,
    setExpanded,
    requestSummary,
    async retry() {
      if (disposed) return;
      const expectedCommand = command;
      retention.capacity = undefined;
      publish();
      if (disposed || command !== expectedCommand) return;
      if (snapshot.status.state !== "ready") {
        if (query) await setQuery(query, true);
      } else {
        const work: Promise<void>[] = [];
        const saved = refusedViewport ?? viewport;
        if (saved) work.push(demandViewport(saved, true));
        for (const scope of ["filtered", "all"] as const)
          if (
            refusedSummaries.has(scope) ||
            snapshot.getSummary(scope).state === "error"
          )
            work.push(requestSummary(scope));
        await Promise.all(work);
      }
    },
    checkExpiry: () => {
      if (!disposed) sessionController.checkExpiry();
    },
    createViewBudget: () => retention.cache.views.create(),
    getDiagnostics() {
      const cache = retention.cache.snapshot(),
        schedulerState = scheduler.getSnapshot();
      return Object.freeze({
        scopes: cache.scopes,
        payloadEntries: cache.payloadEntries,
        payloadBytes: cache.payloadBytes,
        metadataBytes: cache.metadataBytes,
        measurements: cache.measurements,
        selectedIds: cache.selectedIds,
        cellRanges: cache.cellRanges,
        ingressBytes: cache.ingressBytes,
        topology: cache.topology,
        expansions: cache.expansions,
        stores: cache.stores,
        active: schedulerState.active,
        queued: schedulerState.queued,
        subscribers: schedulerState.subscribers,
        evidenceNodes: sessionController.retention().nodes,
        listeners: listeners.size,
        ...(retention.capacity ? { capacity: retention.capacity } : {}),
      });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      retention.cache.views.dispose();
      command++;
      exportController?.dispose();
      listeners.clear();
      for (const key of listenerKeys.values()) retention.dropGlobal(key);
      listenerKeys.clear();
      clearViewportReads();
      summaryPending.clear();
      refusedSummaries.clear();
      clearPendingViewport();
      viewport = undefined;
      refusedViewport = undefined;
      feedStatus = "off";
      watcher?.dispose();
      sessionController.dispose();
      scheduler.dispose();
      releasePreparationLease();
      retention.clearBodies();
      retention.clearIntent();
      retention.dropGlobal("viewport");
      retention.dropGlobal("configuration");
      query = undefined;
      viewQuery = undefined;
      queryKey = undefined;
      snapshot = createModelView(
        sessionController.getSnapshot(),
        retention,
        undefined,
        provider.capabilities,
        new Set(),
        new Set(),
        blockSize,
        viewCache,
      );
    },
  };
}
