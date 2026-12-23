import { createLiveCoordinator } from "./live-coordinator";
import { watchRecord } from "./live-admission";
import { createViewportOwners } from "./viewport-owners";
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
import { createModelView, ModelViewCache, type ModelBlock } from "./model-view";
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
} from "./model-types";
import type {
  PretableRemoteProvider,
  PretableRemoteNotificationStatus,
  PretableRemoteQuery,
  PretableRemoteResult,
  PretableRemoteSession,
  PretableRemoteWatchedSession,
} from "./types";

let nextContinuity = 0;

/** Creates an explicitly owned headless server read model. Construction and all
 * synchronous reads are inert; call setQuery and declare viewport demand.
 * Provider transports must enforce decoded response limits independently.
 * @public */
export function createRemoteModel<TRow extends object, TColumns>(
  provider: PretableRemoteProvider<TRow, TColumns>,
  options: PretableRemoteModelOptions = {},
): PretableRemoteModel<TRow, TColumns> {
  let feed = options.notifications ? provider.notifications : undefined;
  if (
    options.notifications &&
    (typeof feed?.watch !== "function" || typeof feed.open !== "function")
  ) {
    if (!options.liveValues)
      throw new TypeError("Remote notifications are unsupported");
    feed = undefined;
  }
  let continuityId = ++nextContinuity;
  let rangeDenied = false;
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
  const viewports = createViewportOwners<TRow>({
    retention,
    blockSize,
    publish,
    scopesChanged: () => live?.coverageChanged(),
    apply,
    retry,
    snapshot: () => snapshot,
    read: (block) =>
      sessionController.read(block.route, block.start, block.end),
    cancel: (keys) => sessionController.cancelReadsExcept(keys),
    prioritize(keys, focus) {
      scheduler.replaceDemand(
        "viewport",
        [...keys].map((key) => ({
          generation: snapshot.generation,
          kind: "read",
          key,
          priority: focus.has(key) ? "focused" : "visible",
          focusOrder: focus.get(key),
        })),
      );
    },
  });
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
      // At full residency every miss would displace a prepared frame. Keep
      // it queued under normal demand ownership until release wakes the scheduler.
      if (
        op.kind === "read" &&
        !op.root &&
        retention.cache.fullyPinned(op.generation)
      )
        return;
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
  const prepareResponse = createPreparationQueue();
  const sessionController = createRemoteSessionController(provider, {
    notifications: feed,
    onRetiredDenial: clearMatchingExport,
    prepareResponse,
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
      continuityId = ++nextContinuity;
      rangeDenied = event.reason === "range-unauthorized";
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
        viewports.prune((block) => !deniedBranch(block.route), "denial");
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
        // denyRange already removed these ranges and their evidence. Calling
        // evictRange again would replace the session snapshot before it can
        // publish the denial to observers and run provider abort callbacks.
        retention.prepare({ drops, expanded })?.commit();
      }
      if (
        event.reason === "session-unauthorized" ||
        event.reason === "consistency"
      ) {
        retention.close(event.generation);
        retention.clearIntent();
        viewports.reset(event.generation, true);
        summaryPending.clear();
        refusedSummaries.clear();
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
              viewports.has(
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
        const previousCapacity = retention.capacity;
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
          // Exact byte costs and concurrent fills can exhaust the remaining
          // headroom after dispatch. Hold this charged response under its
          // original deadline and replan it once presentation releases B.
          if (
            record.kind === "payload" &&
            (retention.capacity === "payload-capacity" ||
              retention.capacity === "minimum-visible-too-large" ||
              retention.capacity === "metadata-capacity")
          ) {
            const wait = retention.cache.waitForPresentation(
              record.scope,
              input.signal,
            );
            if (wait) {
              retention.capacity = previousCapacity;
              await wait;
              continue;
            }
          }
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
        const focusOrder =
          operation.kind === "read" && !operation.root
            ? viewports.focusOrder(operation.key)
            : undefined;
        return await scheduler.schedule(
          {
            ...operation,
            priority: focusOrder === undefined ? undefined : "focused",
            focusOrder,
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
  let viewCache = new ModelViewCache<TRow>();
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
  const live:
    ReturnType<typeof createLiveCoordinator<TRow, TColumns>> | undefined =
    options.liveValues
      ? createLiveCoordinator<TRow, TColumns>({
          source:
            feed && typeof provider.liveValues?.pull === "function"
              ? provider.liveValues
              : undefined,
          capabilities: provider.capabilities,
          blockSize,
          now: options.now ?? Date.now,
          session: sessionController,
          scheduler,
          retention,
          viewports,
          prepareResponse,
          snapshot: () => snapshot,
          query: () => viewQuery,
          notify,
          clearDenied: clearMatchingExport,
          install(candidate, projection) {
            summaryPending.clear();
            refusedSummaries.clear();
            snapshot = candidate;
            viewCache = projection;
            watchGeneration = candidate.generation;
            feedStatus = "checking";
          },
          startWatch,
        })
      : undefined;
  const watcher =
    feed &&
    createNotificationWatch(
      (request) => feed!.watch(request),
      (status) => {
        if (disposed || watchGeneration === undefined || feedStatus === status)
          return;
        feedStatus = status;
        if (status === "refresh-required") live?.failed();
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
      live?.stop(feedStatus === "refresh-required");
      watcher.stop();
      return;
    }
    if (watchGeneration === snapshot.generation) return;
    const generation = (watchGeneration = snapshot.generation);
    const session = sessionController.watchedSession();
    feedStatus = "refresh-required";
    if (!session) return live?.failed();
    // Leave enough ingress for at least one data read and its owned copy.
    // A retiring attempt can outlive its view, so its charge is independent.
    const cache = retention.cache;
    const { ingressBytes, responseBytes } = cache.limits;
    if (ingressBytes < 2 * responseBytes + 1024) return live?.failed();
    const lease = cache.reserveIngress(1024);
    if (!lease) return live?.failed();
    const previousCapacity = retention.capacity;
    const plan = retention.prepare({
      additions: [watchRecord(generation, session)],
    });
    retention.capacity = previousCapacity;
    if (!plan || plan.evictions.length || !plan.commit()) {
      plan?.discard();
      cache.releaseIngress(lease);
      return live?.failed();
    }
    feedStatus = "checking";
    startWatch(session, generation, lease);
  }
  function startWatch(
    session: PretableRemoteWatchedSession,
    generation: number,
    lease: object,
    required?: string,
  ) {
    const key = "watch:" + generation;
    const { cache } = retention;
    watcher!.start(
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
      live?.watch(generation, session, required),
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
    const revoke = () => live?.revoke(denied);
    const captured = exportController?.handle.getSnapshot().request?.session;
    if (
      captured &&
      captured.sessionId === denied.sessionId &&
      captured.queryKey === denied.queryKey &&
      captured.resultToken === denied.resultToken
    )
      exportController?.clear(revoke);
    else revoke();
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
      new Set(viewports.pending.keys()),
      new Set(summaryPending.keys()),
      blockSize,
      viewCache,
      !!query && !queryRejected,
      projectionRevision,
      continuityId,
    );
    const visible = snapshot;
    // Feed abort may synchronously trigger download. Stage the grid and
    // export snapshots first, then retire the feed before notifying observers.
    const clearExport = invalidateExport && exportController;
    invalidateExport = false;
    const denied = rangeDenied;
    rangeDenied = false;
    const sync = () => {
      if (denied) {
        live?.failed();
        viewports.revoke();
      }
      if (visible === snapshot) syncWatch();
    };
    if (clearExport) clearExport.clear(sync);
    else sync();
    if (visible === snapshot) live?.coverageChanged();
    if (visible === snapshot) notify();
  }
  function notify() {
    // A commit hook may pause or declare new viewport demand synchronously.
    // Deliver these changes once all frames are installed. Revocation and
    // superseding generations still publish immediately.
    if (
      live?.installing === snapshot.generation &&
      snapshot.status.state === "ready" &&
      snapshot.error?.code !== "unauthorized"
    )
      return;
    const expected = snapshot;
    const expectedFeed = feedStatus;
    const expectedLive = live?.controller.getSnapshot();
    for (const listener of [...listeners]) {
      if (
        disposed ||
        snapshot !== expected ||
        feedStatus !== expectedFeed ||
        expectedLive !== live?.controller.getSnapshot()
      )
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
    viewports.scheduleReplay();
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
      viewports.reset(undefined, true);
      summaryPending.clear();
      refusedSummaries.clear();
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
    retention.dropGlobal("configuration");
    query = next;
    queryKey = prepared.queryKey;
    viewports.reset(undefined, true);
    summaryPending.clear();
    refusedSummaries.clear();
    retention.capacity = undefined;
    if (scopeChanged) {
      invalidateExport = true;
    }
    await sessionController.setQuery(next);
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
    viewports.prune(
      (block) =>
        !block.route.length ||
        index?.rank(remoteGroupId(block.route), 0) !== undefined,
    );
    if (disposed || expectedCommand !== command) return true;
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
  async function retry(
    run: () => Promise<void>,
    wantsSummary?: (scope: "filtered" | "all") => boolean,
  ) {
    if (disposed) return;
    const expectedCommand = command;
    // Direct retry owns the legacy model-wide refusal and one-shot summaries.
    if (!wantsSummary) {
      retention.capacity = undefined;
      publish();
    }
    if (disposed || command !== expectedCommand) return;
    if (snapshot.status.state !== "ready") {
      if (query) await setQuery(query, true);
    } else {
      const work: Promise<void>[] = [run()];
      for (const scope of ["filtered", "all"] as const)
        if (
          (!wantsSummary || wantsSummary(scope)) &&
          (refusedSummaries.has(scope) ||
            snapshot.getSummary(scope).state === "error")
        )
          work.push(requestSummary(scope));
      await Promise.all(work);
    }
  }
  return {
    ...(exportController && { exportJob: exportController.handle }),
    ...(live && { liveValues: live.controller }),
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
    demandViewport: viewports.demandViewport,
    registerView: viewports.registerView,
    setExpanded,
    requestSummary,
    retry: viewports.retry,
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
      live?.dispose();
      retention.cache.views.dispose();
      command++;
      exportController?.dispose();
      listeners.clear();
      for (const key of listenerKeys.values()) retention.dropGlobal(key);
      listenerKeys.clear();
      viewports.dispose();
      summaryPending.clear();
      refusedSummaries.clear();
      feedStatus = "off";
      watcher?.dispose();
      sessionController.dispose();
      scheduler.dispose();
      releasePreparationLease();
      retention.clearBodies();
      retention.clearIntent();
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
