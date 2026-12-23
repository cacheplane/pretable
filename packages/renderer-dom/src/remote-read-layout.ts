import {
  readLayout,
  type ReadLayoutResult,
  type RowMetricsReader,
} from "@pretable-internal/layout-core";
import type {
  PretableRemoteModelSnapshot,
  PretableRemoteNode,
  PretableRemoteSlot,
} from "@pretable/core";
import {
  RemoteMetrics,
  type RemoteAnchor,
  type RemoteMetricsPreparation,
  type RemoteMeasurementBudget,
} from "./remote-metrics";
/** The accepted view can stay stale while command generation advances. */
function projectionIdentity(
  snapshot: PretableRemoteModelSnapshot<object> | undefined,
): string {
  if (!snapshot) return "empty";
  const status = snapshot.status;
  return status.state === "ready" || status.state === "stale"
    ? JSON.stringify([
        snapshot.acceptedGeneration,
        status.session.queryKey,
        status.session.sessionId,
        status.session.resultToken,
      ])
    : `pending:${snapshot.generation}`;
}
// A verified value change keeps the DOM identity but must remeasure content.
// Metric reuse remains tied to projectionIdentity, including the exact session.
function presentationIdentity(
  snapshot: PretableRemoteModelSnapshot<object> | undefined,
) {
  return snapshot?.continuityId === undefined
    ? projectionIdentity(snapshot)
    : "continuity:" + snapshot.continuityId;
}
/** Type and node kind are part of identity; status addresses never become record IDs. */
export function remoteLayoutNodeKey(node: PretableRemoteNode<object>): string {
  return identityKey(node.kind, node.id);
}
function identityKey(
  kind: "group" | "leaf",
  id: PretableRemoteNode<object>["id"],
) {
  return JSON.stringify([kind, typeof id, Object.is(id, -0) ? "-0" : id]);
}
export interface RemoteLayoutValue<TRow extends object> {
  readonly slot: PretableRemoteSlot<TRow>;
  readonly presentationKey: string;
  readonly businessKey?: string;
}
export interface RemoteLayoutViewport {
  readonly scrollTop: number;
  readonly viewportHeight: number;
  readonly overscan: number;
}
export interface RemoteLayoutState<
  TRow extends object,
> extends ReadLayoutResult<RemoteLayoutValue<TRow>> {
  readonly snapshot?: PretableRemoteModelSnapshot<TRow>;
  /** A missing identity within a result keeps absolute offset. Refresh also tries ancestors and prior rank. */
  readonly anchor: "identity" | "unavailable" | "none";
}
/** Separate cache-owned reservation for current/candidate derived rank maps. A
 * successful reservation stays charged until release; release must not throw.
 * Count/ID sizing happens cooperatively before allocating the candidate map.
 */
export interface RemoteProjectionBudget {
  reserve(bytes: number): (() => void) | undefined;
}
export interface RemoteLayoutOptions {
  readonly estimate: number;
  readonly measurementCap: number;
  readonly measurementBudget?: RemoteMeasurementBudget;
  readonly projectionBudget?: RemoteProjectionBudget;
  /** The host stages these charges for each layout mutation and releases them
   * on supersession or failure. Roll back staged charges before returning false. */
  readonly reserveViewport?: (bytes: number, scrollTop: number) => boolean;
}
/** No subscription, provider, clock, or demand side effects. The host advances
 * preparation outside render and commits only accepted immutable model views.
 * Old geometry remains published throughout preparation. Input wiring is separate.
 */
export class RemoteLayoutAdapter<TRow extends object> {
  private readonly metrics: RemoteMetrics;
  private ranks = new Map<string, number>();
  private snapshot: PretableRemoteModelSnapshot<TRow> | undefined;
  private viewport: RemoteLayoutViewport = {
    scrollTop: 0,
    viewportHeight: 600,
    overscan: 2,
  };
  private state: RemoteLayoutState<TRow>;
  // A live replacement may be shorter only because it has not been measured.
  // Remember the desired within-row offset separately from the estimated top.
  private pendingAnchor?: RemoteAnchor;
  private token = 0;
  private busy = false;
  private disposed = false;
  private releaseProjection: (() => void) | undefined;
  private cancelPending: (() => void) | undefined;
  constructor(private readonly options: RemoteLayoutOptions) {
    this.metrics = new RemoteMetrics(
      0,
      options.estimate,
      options.measurementCap,
      (id) => this.ranks.get(id),
      options.measurementBudget,
    );
    this.state = this.plan(undefined, this.metrics, "none");
  }
  private exclusive<T>(work: () => T): T {
    if (this.busy) throw new Error("Reentrant remote layout mutation");
    if (this.disposed) throw new Error("Disposed remote layout");
    this.busy = true;
    try {
      return work();
    } finally {
      this.busy = false;
    }
  }
  private plan(
    snapshot: PretableRemoteModelSnapshot<TRow> | undefined,
    metrics: RowMetricsReader,
    anchor: RemoteLayoutState<TRow>["anchor"],
    scrollTop = this.viewport.scrollTop,
  ): RemoteLayoutState<TRow> {
    const reserve = this.options.reserveViewport;
    const plan = readLayout({
      ...this.viewport,
      scrollTop,
      rowMetrics: metrics,
      beforeMaterialize:
        reserve && snapshot
          ? (start, end) => {
              // Bound the sizing pass itself, even with an untrusted overscan.
              // This includes geometry, slot references, values and aligned arrays.
              if (!reserve((end - start) * 512, scrollTop)) return false;
              let bytes =
                presentationIdentity(snapshot).length * 2 * (end - start);
              for (let index = start; index < end; index++) {
                const slot = snapshot.readSlot(index);
                if (!slot)
                  throw new Error("Remote snapshot and geometry disagree");
                if (slot.kind === "loaded") {
                  // Both the measurement ID and the presentation key include this ID.
                  bytes += remoteLayoutNodeKey(slot.node).length * 4;
                } else {
                  for (const segment of slot.route) {
                    bytes +=
                      96 +
                      2 *
                        (JSON.stringify(segment.columnId).length +
                          JSON.stringify(segment.key).length);
                  }
                }
              }
              return reserve(bytes, scrollTop);
            }
          : undefined,
      readRange: (start, end) => {
        const values: RemoteLayoutValue<TRow>[] = [];
        for (let index = start; index < end; index++) {
          const slot = snapshot?.readSlot(index);
          if (!slot) throw new Error("Remote snapshot and geometry disagree");
          const businessKey =
            slot.kind === "loaded" ? remoteLayoutNodeKey(slot.node) : undefined;
          const identity =
            businessKey ??
            JSON.stringify([
              "status",
              slot.kind === "loaded"
                ? []
                : slot.route.map((segment) => [
                    segment.columnId,
                    typeof segment.key,
                    Object.is(segment.key, -0) ? "-0" : segment.key,
                  ]),
              slot.kind === "loaded" ? 0 : slot.ordinal,
            ]);
          values.push(
            Object.freeze({
              slot,
              presentationKey: `${presentationIdentity(snapshot)}:${identity}`,
              ...(businessKey === undefined ? {} : { businessKey }),
            }),
          );
        }
        return values;
      },
    });
    return Object.freeze({ ...plan, snapshot, anchor });
  }
  private capture(): RemoteAnchor | undefined {
    const index = this.metrics.getIndexForOffset(this.state.scrollTop);
    const slot = this.snapshot?.readSlot(index);
    return slot?.kind === "loaded"
      ? this.metrics.captureAnchor(
          remoteLayoutNodeKey(slot.node),
          this.state.scrollTop,
        )
      : undefined;
  }
  // Resolve once at commit, using the latest scroll input. Never fetch a
  // missing ancestor or jump again when a delayed child becomes resident.
  private replacementTop(
    snapshot: PretableRemoteModelSnapshot<TRow>,
    ranks: ReadonlyMap<string, number>,
    metrics: RowMetricsReader,
  ) {
    const before = this.snapshot?.status;
    if (
      snapshot.status.state !== "ready" ||
      !before ||
      (before.state !== "ready" && before.state !== "stale")
    )
      return this.viewport.scrollTop;
    if (
      !snapshot.displayCount ||
      before.session.queryKey !== snapshot.status.session.queryKey
    )
      return 0;
    const prior = this.metrics.getIndexForOffset(this.state.scrollTop);
    const anchor = this.capture();
    let rank = anchor ? ranks.get(anchor.id) : undefined;
    if (rank === undefined) {
      for (const id of this.snapshot?.getAncestorIds?.(prior) ?? []) {
        rank = ranks.get(identityKey("group", id));
        if (rank !== undefined) break;
      }
    }
    rank ??= Math.min(prior, snapshot.displayCount - 1);
    const within = this.state.scrollTop - this.metrics.getOffsetForIndex(prior);
    return (
      metrics.getOffsetForIndex(rank) +
      Math.max(0, Math.min(within, metrics.getHeight(rank) - 1))
    );
  }
  private publish(anchor?: RemoteAnchor): void {
    const restored = anchor ? this.metrics.restoreAnchor(anchor) : undefined;
    this.state = this.plan(
      this.snapshot,
      this.metrics,
      anchor ? (restored === undefined ? "unavailable" : "identity") : "none",
      restored ?? this.viewport.scrollTop,
    );
    this.viewport = { ...this.viewport, scrollTop: this.state.scrollTop };
  }
  getState(): RemoteLayoutState<TRow> {
    return this.state;
  }
  /** A private successor can read the current anchor without mutating the
   * displayed adapter, its active preparation, or its measurement budget. */
  prepare(
    snapshot: PretableRemoteModelSnapshot<TRow>,
    predecessor: RemoteLayoutAdapter<TRow> = this,
  ): {
    advance(maxUnits: number): boolean;
    commit(): boolean;
    cancel(): void;
  } {
    return this.exclusive(() => {
      this.cancelPending?.();
      const token = ++this.token;
      let iterator = snapshot.loadedEntries()[Symbol.iterator]();
      let phase: "size" | "map" | "metrics" = "size";
      let bytes = 128;
      const ranks = new Map<string, number>();
      let release: (() => void) | undefined;
      let pending: RemoteMetricsPreparation | undefined;
      let done = false,
        closed = false,
        refused = false;
      const cancel = () => {
        if (closed) return;
        closed = true;
        pending?.cancel();
        release?.();
        release = undefined;
        ranks.clear();
        if (this.cancelPending === cancel) this.cancelPending = undefined;
      };
      this.cancelPending = cancel;
      return {
        advance: (maxUnits) =>
          closed || this.disposed
            ? true
            : this.exclusive(() => {
                if (!Number.isSafeInteger(maxUnits) || maxUnits < 1)
                  throw new RangeError("Invalid preparation slice");
                if (closed || refused || token !== this.token) return true;
                try {
                  if (phase === "metrics") {
                    done = pending!.advance(maxUnits);
                    return done;
                  }
                  for (let unit = 0; unit < maxUnits; unit++) {
                    const entry = iterator.next();
                    if (entry.done) {
                      if (phase === "size") {
                        release = this.options.projectionBudget?.reserve(bytes);
                        if (this.options.projectionBudget && !release) {
                          refused = true;
                          return true;
                        }
                        iterator = snapshot.loadedEntries()[Symbol.iterator]();
                        phase = "map";
                      } else {
                        // Different accepted generations cannot inherit prior result measurements.
                        const rankOf = ranks.get.bind(ranks);
                        pending = this.metrics.prepareSync(
                          snapshot.displayCount,
                          rankOf,
                          projectionIdentity(this.snapshot) ===
                            projectionIdentity(snapshot),
                        );
                        phase = "metrics";
                        return false;
                      }
                    } else {
                      const key = remoteLayoutNodeKey(entry.value.node);
                      if (phase === "size") bytes += 128 + key.length * 2;
                      else {
                        if (ranks.has(key))
                          throw new Error("Duplicate remote business identity");
                        ranks.set(key, entry.value.index);
                      }
                    }
                  }
                  return false;
                } catch (error) {
                  cancel();
                  throw error;
                }
              }),
        commit: () =>
          closed || this.disposed
            ? false
            : this.exclusive(() => {
                if (closed || refused || !done || token !== this.token) {
                  cancel();
                  return false;
                }
                try {
                  const sameResult =
                    projectionIdentity(this.snapshot) ===
                    projectionIdentity(snapshot);
                  const anchor = sameResult ? this.capture() : undefined;
                  const desired = sameResult
                    ? this.pendingAnchor
                    : snapshot.status.state === "ready" &&
                        snapshot.continuityId !== undefined &&
                        snapshot.continuityId ===
                          predecessor.snapshot?.continuityId
                      ? (predecessor.pendingAnchor ?? predecessor.capture())
                      : undefined;
                  const metrics = pending!.read();
                  if (!metrics) {
                    cancel();
                    return false;
                  }
                  const rank = anchor ? ranks.get(anchor.id) : undefined;
                  const top = !sameResult
                    ? predecessor.replacementTop(snapshot, ranks, metrics)
                    : rank === undefined
                      ? this.viewport.scrollTop
                      : metrics.getOffsetForIndex(rank) + anchor!.offset;
                  const state = this.plan(
                    snapshot,
                    metrics,
                    anchor
                      ? rank === undefined
                        ? "unavailable"
                        : "identity"
                      : "none",
                    top,
                  );
                  if (!pending!.commit()) {
                    cancel();
                    return false;
                  }
                  const oldRelease = this.releaseProjection;
                  this.releaseProjection = release;
                  release = undefined;
                  const desiredRank = desired && ranks.get(desired.id);
                  this.pendingAnchor =
                    desired &&
                    desiredRank !== undefined &&
                    state.scrollTop !==
                      metrics.getOffsetForIndex(desiredRank) + desired.offset
                      ? desired
                      : undefined;
                  this.ranks = ranks;
                  this.snapshot = snapshot;
                  this.state = state;
                  this.viewport = {
                    ...this.viewport,
                    scrollTop: state.scrollTop,
                  };
                  closed = true;
                  this.cancelPending = undefined;
                  oldRelease?.();
                  return true;
                } catch (error) {
                  cancel();
                  throw error;
                }
              }),
        cancel: () => {
          if (!closed && !this.disposed) this.exclusive(cancel);
        },
      };
    });
  }
  setViewport(viewport: RemoteLayoutViewport): void {
    this.exclusive(() => {
      if (
        !Number.isFinite(viewport.scrollTop) ||
        !Number.isFinite(viewport.viewportHeight) ||
        viewport.viewportHeight < 0
      )
        throw new RangeError("Invalid viewport");
      this.pendingAnchor = undefined;
      this.viewport = { ...viewport };
      // There is no scroll extent to clamp against until the first projection.
      if (this.snapshot) this.publish();
    });
  }
  reveal(index: number): void {
    this.exclusive(() => {
      if (
        !Number.isSafeInteger(index) ||
        index < 0 ||
        index >= this.metrics.rowCount
      )
        return;
      this.pendingAnchor = undefined;
      const top = this.metrics.getOffsetForIndex(index),
        height = this.metrics.getHeight(index);
      let scrollTop = this.state.scrollTop;
      if (top < scrollTop) scrollTop = top;
      else if (top + height > scrollTop + this.viewport.viewportHeight)
        scrollTop = top + height - this.viewport.viewportHeight;
      this.viewport = { ...this.viewport, scrollTop };
      this.publish();
    });
  }
  measureBatch(entries: readonly { id: string; height: number }[]): boolean {
    return this.exclusive(() => {
      for (const entry of entries)
        if (!this.ranks.has(entry.id))
          throw new Error("Cannot measure a status or unavailable row");
      let anchor = this.capture();
      if (!this.metrics.measureBatch(entries)) return false;
      const desired = this.pendingAnchor;
      if (desired) {
        // A row below the anchor can extend the scroll range even if the
        // anchor itself still matches the estimate and needs no measurement.
        const rank = this.ranks.get(desired.id)!;
        const lastPixel = Math.max(0, this.metrics.getHeight(rank) - 1);
        anchor = {
          id: desired.id,
          offset: Math.min(desired.offset, lastPixel),
        };
        // Only a measured shorter row can reduce the requested offset.
        if (
          anchor.offset < desired.offset &&
          entries.some(({ id }) => id === desired.id)
        )
          this.pendingAnchor = anchor;
      }
      this.cancelPending?.();
      this.cancelPending = undefined;
      this.token++;
      this.publish(anchor);
      if (
        this.pendingAnchor &&
        this.metrics.restoreAnchor(this.pendingAnchor) === this.state.scrollTop
      )
        this.pendingAnchor = undefined;
      return true;
    });
  }
  evictMeasurements(ids: readonly string[]): boolean {
    return this.exclusive(() => {
      const anchor = this.capture();
      if (!this.metrics.evictMeasurements(ids)) return false;
      this.cancelPending?.();
      this.cancelPending = undefined;
      this.token++;
      this.publish(anchor);
      return true;
    });
  }
  invalidateMeasurements(): boolean {
    return this.exclusive(() => {
      const anchor = this.capture();
      if (!this.metrics.invalidateMeasurements()) return false;
      this.cancelPending?.();
      this.cancelPending = undefined;
      this.token++;
      this.publish(anchor);
      return true;
    });
  }
  dispose(): void {
    if (this.disposed) return;
    this.exclusive(() => {
      this.cancelPending?.();
      this.cancelPending = undefined;
      if (!this.metrics.invalidateMeasurements())
        throw new Error("Measurement owner refused disposal release");
      this.releaseProjection?.();
      this.releaseProjection = undefined;
      this.ranks.clear();
      this.snapshot = undefined;
      this.pendingAnchor = undefined;
      this.state = this.plan(
        undefined,
        new RemoteMetrics(0, this.options.estimate, 0, () => undefined),
        "none",
        0,
      );
      this.disposed = true;
      this.token++;
    });
  }
}
