import type {
  PretableRemoteCapacity,
  PretableRemoteModelSnapshot,
  PretableRemoteView,
  PretableRemoteViewHooks,
  PretableRemoteViewport,
} from "./model-types";
import { alignedModelBlock, type ModelBlock } from "./model-view";
import { wireBytes, type ModelRetention } from "./model-retention";
import { rangeAddress } from "./validate-response";
import { createViewportReads } from "./viewport-reads";
import { createViewBarrier } from "./view-barrier";
import type { CacheRecord } from "./cache";
import type { PretableRemoteSignal } from "./types";

interface Options<TRow extends object> {
  retention: ModelRetention<TRow>;
  blockSize: number;
  snapshot(): PretableRemoteModelSnapshot<TRow>;
  apply(plan: ReturnType<ModelRetention<TRow>["prepare"]>): boolean;
  read(block: ModelBlock): Promise<void>;
  cancel(keys: ReadonlySet<string>): void;
  prioritize(
    keys: ReadonlySet<string>,
    focus: ReadonlyMap<string, number>,
  ): void;
  publish(): void;
  scopesChanged?(): void;
  retry(
    run: () => Promise<void>,
    wantsSummary?: (scope: Scope) => boolean,
  ): Promise<void>;
}

type Scope = "filtered" | "all";
type Intent = { generation: number; viewport: PretableRemoteViewport };
interface Waiter {
  keys: Set<string>;
  promise: Promise<void>;
  finish(): void;
}
class Owner {
  blocks = new Map<string, ModelBlock>();
  waiters = new Set<Waiter>();
  scopes = new Set<Scope>();
  focus?: string;
  order = 0;
  projectionChanged = false;
  pruned?: Set<string>;
  accepted?: PretableRemoteViewport;
  refused?: PretableRemoteViewport;
  capacity?: PretableRemoteCapacity;
  intent?: Intent;
  scheduled?: Intent;
  release?: () => void;
  constructor(readonly key: string) {}
}

const limit = 64;
const sameBounds = (
  a: PretableRemoteViewport | undefined,
  b: PretableRemoteViewport,
) => a?.start === b.start && a.end === b.end;

/** Demand and completion belong to each view. Block protection, staging and
 * physical scheduling belong to the model, including its direct API caller. */
export function createViewportOwners<TRow extends object>(
  options: Options<TRow>,
) {
  const { retention, blockSize, publish } = options;
  const budget = retention.cache.views.create();
  const barrier = createViewBarrier<TRow>();
  const direct = new Owner("viewport");
  const owners = new Set([direct]);
  let sequence = 0;
  let disposed = false;
  let wanted = new Map<string, ModelBlock>();
  const focused = new Map<string, number>();
  const reads = createViewportReads(
    (key) => options.read(wanted.get(key)!),
    (key) => {
      for (const owner of owners) {
        if (owner.blocks.has(key)) settle(owner);
      }
      publish();
    },
  );

  function settle(owner: Owner) {
    for (const waiter of owner.waiters) {
      for (const key of waiter.keys)
        if (!owner.blocks.has(key) || !reads.pending.has(key))
          waiter.keys.delete(key);
      if (!waiter.keys.size) {
        owner.waiters.delete(waiter);
        waiter.finish();
      }
    }
  }
  function wait(
    owner: Owner,
    keys: Set<string>,
  ): { promise: Promise<void>; cancel?: () => void } | undefined {
    if (!keys.size) return { promise: Promise.resolve() };
    for (const waiter of owner.waiters)
      if (
        waiter.keys.size === keys.size &&
        [...keys].every((key) => waiter.keys.has(key))
      )
        return { promise: waiter.promise };
    // One bounded record per distinct outstanding set. Identical demands share it.
    const release = budget.viewportBudget.reserve(128 + 32 * keys.size);
    if (!release) return;
    let finish!: () => void;
    const promise = new Promise<void>((resolve) => {
      finish = () => {
        release();
        resolve();
      };
    });
    const waiter = { keys, promise, finish };
    owner.waiters.add(waiter);
    return {
      promise,
      cancel() {
        owner.waiters.delete(waiter);
        finish();
      },
    };
  }

  function union(owner?: Owner, replacement?: Map<string, ModelBlock>) {
    const result = new Map<string, ModelBlock>();
    for (const current of owners)
      for (const [key, block] of current === owner
        ? replacement!
        : current.blocks)
        result.set(key, block);
    return result;
  }
  function prioritize() {
    focused.clear();
    for (const owner of [...owners].sort((a, b) => a.order - b.order))
      if (owner.focus && !focused.has(owner.focus))
        focused.set(owner.focus, owner.order);
    options.prioritize(new Set(wanted.keys()), focused);
    reads.dispatch(wanted.size, new Set(focused.keys()));
  }
  function retain(next: Map<string, ModelBlock>) {
    wanted = next;
    reads.retain(next);
    for (const owner of owners) settle(owner);
  }
  function sync(next: Map<string, ModelBlock>) {
    retain(next);
    options.cancel(new Set(next.keys()));
    if (disposed || wanted !== next) return;
    prioritize();
  }

  function project(viewport: PretableRemoteViewport) {
    const snapshot = options.snapshot();
    const index = snapshot.displayCount
      ? retention.index(snapshot.rootCount)
      : undefined;
    const blocks = new Map<string, ModelBlock>();
    let focus: string | undefined;
    for (
      let rank = viewport.start;
      index && rank < Math.min(viewport.end, index.rowCount);
    ) {
      const address = index.spanAt(rank)!;
      const route =
        address.parent === null
          ? []
          : retention.groups.get(address.parent)!.route;
      const block = alignedModelBlock(route, address.ordinal, blockSize);
      const key = rangeAddress(route, block.start, block.end);
      blocks.set(key, block);
      if (blocks.size > limit) return;
      const end =
        rank + Math.min(block.end - address.ordinal, address.end - rank);
      if (
        viewport.focusIndex !== undefined &&
        viewport.focusIndex >= rank &&
        viewport.focusIndex < end
      )
        focus = key;
      rank = end;
    }
    return { blocks, focus };
  }

  function clearIntent(owner: Owner) {
    if (owner.intent) retention.dropGlobal(owner.key + "-intent");
    owner.intent = owner.scheduled = undefined;
  }

  function viewportRecord(
    owner: Owner,
    blocks: Map<string, ModelBlock>,
  ): CacheRecord {
    return {
      scope: -1,
      key: owner.key,
      kind: "external",
      value: undefined,
      metadataBytes:
        128 +
        wireBytes([...blocks.values()]) * 2 +
        [...blocks.keys()].reduce((bytes, key) => bytes + 8 * key.length, 0),
    };
  }

  function demand(
    owner: Owner,
    input: PretableRemoteViewport,
    mode: "request" | "retry" | "deferred" | "transfer" = "request",
  ): Promise<void> {
    if (disposed || !owners.has(owner)) return Promise.resolve();
    const force = mode !== "request";
    const transferring = mode === "transfer";
    const replay = transferring || mode === "deferred";
    const { start, end, focusIndex } = input;
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      end < start ||
      (focusIndex !== undefined &&
        (!Number.isSafeInteger(focusIndex) ||
          focusIndex < start ||
          focusIndex >= end))
    )
      return Promise.reject(new RangeError("Invalid viewport"));
    const viewport = Object.freeze({ start, end, focusIndex });
    if (!force && sameBounds(owner.refused, viewport)) return Promise.resolve();
    const previous = retention.capacity;
    function refuse(reason: PretableRemoteCapacity = "metadata-capacity") {
      if (!replay || !owner.refused) {
        owner.refused = viewport;
        owner.capacity = reason;
      }
      retention.capacity = owner === direct ? owner.capacity : previous;
      if (replay) clearIntent(owner);
      if (!transferring) publish();
      return Promise.resolve();
    }
    if (end - start > blockSize * limit)
      return refuse("minimum-visible-too-large");
    const snapshot = options.snapshot();
    if (snapshot.status.state !== "ready") {
      const plan = retention.prepare({
        additions: [
          {
            scope: -1,
            key: owner.key + "-intent",
            kind: "external",
            value: undefined,
            metadataBytes: 128,
          },
        ],
      });
      if (!options.apply(plan)) return refuse(retention.capacity);
      owner.intent = { generation: snapshot.generation, viewport };
      owner.scheduled = undefined;
      publish();
      return Promise.resolve();
    }

    if (
      !force &&
      !owner.projectionChanged &&
      sameBounds(owner.accepted, viewport)
    ) {
      // Focus-only movement must not retry a failed block.
      const completion = wait(
        owner,
        new Set(
          [...owner.blocks.keys()].filter((key) => reads.pending.has(key)),
        ),
      );
      if (!completion) return refuse();
      const superseded = !!owner.refused;
      if (superseded) {
        if (owner === direct && retention.capacity === owner.capacity)
          retention.capacity = undefined;
        owner.refused = owner.capacity = undefined;
      }
      if (owner.accepted?.focusIndex !== focusIndex) {
        owner.accepted = viewport;
        owner.focus = project(viewport)?.focus;
        owner.order = ++sequence;
        prioritize();
      }
      if (superseded) publish();
      return completion.promise;
    }
    const address = project(viewport);
    if (!address) return refuse("minimum-visible-too-large");
    const { blocks, focus } = address;
    const next = union(owner, blocks);
    if (next.size > limit) return refuse("minimum-visible-too-large");
    const missing = new Set(
      [...blocks.keys()].filter(
        (key) => !retention.cache.get(retention.visible, key),
      ),
    );
    const completion = wait(owner, transferring ? new Set() : missing);
    if (!completion) return refuse();
    const plan = retention.prepare({
      additions: [viewportRecord(owner, blocks)],
      drops: [{ scope: -1, key: owner.key + "-intent" }],
      protectedRanges: new Set(next.keys()),
    });
    if (!options.apply(plan)) {
      completion.cancel?.();
      return refuse(retention.capacity);
    }
    owner.accepted = viewport;
    owner.projectionChanged = false;
    owner.pruned = undefined;
    owner.intent = owner.scheduled = undefined;
    if (!replay) {
      owner.refused = owner.capacity = undefined;
      if (owner === direct) retention.capacity = undefined;
    }
    owner.blocks = blocks;
    owner.focus = focus;
    owner.order = ++sequence;
    if (transferring) return completion.promise;
    for (const key of missing) reads.stage(key);
    sync(next);
    if (!disposed && wanted === next) publish();
    return completion.promise;
  }

  function retry(owner: Owner) {
    if (!owners.has(owner)) return Promise.resolve();
    return options.retry(
      () => {
        const saved = owner.refused ?? owner.accepted;
        return saved ? demand(owner, saved, "retry") : Promise.resolve();
      },
      owner === direct
        ? undefined
        : (scope) => owners.has(owner) && owner.scopes.has(scope),
    );
  }

  function scheduleReplay() {
    const snapshot = options.snapshot();
    if (
      snapshot.status.state !== "ready" ||
      retention.visible !== snapshot.generation
    )
      return;
    for (const owner of owners) {
      const intent = owner.intent;
      if (
        !intent ||
        intent === owner.scheduled ||
        intent.generation !== snapshot.generation
      )
        continue;
      owner.scheduled = intent;
      // Recheck identity after observers have had a chance to replace demand.
      void Promise.resolve().then(() => {
        const current = options.snapshot();
        if (
          owner.intent !== intent ||
          owner.scheduled !== intent ||
          current.status.state !== "ready" ||
          current.generation !== intent.generation
        )
          return;
        void demand(owner, intent.viewport, "deferred");
      });
    }
  }

  function registerView(
    hooks?: PretableRemoteViewHooks<TRow>,
  ): PretableRemoteView {
    const release =
      !disposed && owners.size <= 256 && budget.viewportBudget.reserve(512);
    if (!release) throw new RangeError("Remote view capacity");
    const owner = new Owner("viewport:" + ++sequence);
    owners.add(owner);
    const view = hooks && barrier.attach(hooks);
    owner.release = () => {
      release();
      view?.dispose();
    };
    return {
      get capacity() {
        return owner.capacity;
      },
      demandViewport: (viewport) => demand(owner, viewport),
      retry: () => retry(owner),
      setSummaryScopes(scopes) {
        if (!owners.has(owner)) return;
        owner.scopes = new Set(
          (["filtered", "all"] as const).filter((scope) =>
            scopes.includes(scope),
          ),
        );
        options.scopesChanged?.();
      },
      presented(generation) {
        view?.presented(generation);
      },
      dispose() {
        if (!owners.delete(owner)) return;
        const active = !!owner.accepted || !!owner.blocks.size;
        owner.blocks.clear();
        settle(owner);
        clearIntent(owner);
        retention.dropGlobal(owner.key);
        owner.release?.();
        if (owner.scopes.size) options.scopesChanged?.();
        if (active && !disposed) {
          const next = union();
          options.apply(
            retention.prepare({ protectedRanges: new Set(next.keys()) }),
          );
          sync(next);
          publish();
        }
      },
    };
  }

  /** Stable positions let us project against the latest accepted geometry
   * before installing B. Preserve still-valid blocks for every owner before
   * admitting additions, so one expansion cannot displace another viewport. */
  function prepareTransfer() {
    const next = new Map<string, ModelBlock>();
    const records: CacheRecord[] = [];
    const changes = [...owners]
      .filter((owner) => !!owner.accepted)
      .map((owner) => {
        // A range can resolve a previously expanded group without another
        // expansion command. Recompute every accepted viewport, except for
        // replacements already refused and waiting for explicit Retry.
        const retry = sameBounds(owner.refused, owner.accepted!);
        const address = retry
          ? { blocks: owner.blocks, focus: owner.focus }
          : project(owner.accepted!);
        if (address && !retry)
          for (const key of owner.pruned ?? []) address.blocks.delete(key);
        const retained =
          !address || address.blocks === owner.blocks
            ? owner.blocks
            : new Map(
                [...owner.blocks].filter(([key]) => address.blocks.has(key)),
              );
        for (const [key, block] of retained) next.set(key, block);
        return { owner, address, blocks: retained, refused: false };
      });
    for (const change of changes.sort(
      (a, b) => a.owner.order - b.owner.order,
    )) {
      const { owner, address } = change;
      if (
        address &&
        address.blocks.size === owner.blocks.size &&
        change.blocks.size === owner.blocks.size &&
        !owner.pruned
      )
        continue;
      if (address) {
        const extra = [...address.blocks.keys()].filter(
          (key) => !next.has(key),
        );
        if (next.size + extra.length <= limit) {
          change.blocks = address.blocks;
          for (const key of extra) next.set(key, address.blocks.get(key)!);
        } else change.refused = true;
      } else change.refused = true;
      records.push(viewportRecord(owner, change.blocks));
    }
    const loading = new Set(
      [...next.keys()].filter(
        (key) => !retention.cache.get(retention.visible, key),
      ),
    );
    return {
      records,
      loading,
      protectedRanges: new Set(next.keys()),
      install() {
        for (const { owner, address, blocks, refused } of changes) {
          owner.blocks = blocks;
          owner.focus =
            address?.focus && blocks.has(address.focus)
              ? address.focus
              : undefined;
          owner.projectionChanged = false;
          owner.pruned = undefined;
          if (refused && !owner.refused) {
            owner.refused = owner.accepted;
            owner.capacity = "minimum-visible-too-large";
            if (owner === direct) retention.capacity = owner.capacity;
          }
        }
        wanted = next;
        for (const key of loading) reads.stage(key);
      },
    };
  }

  function retire() {
    reads.retain();
    wanted = new Map();
    focused.clear();
    for (const owner of owners) {
      owner.scheduled = undefined;
      owner.focus = undefined;
      settle(owner);
    }
  }

  function reset(generation?: number, deferBarrier = false) {
    retire();
    // On denial the facade must publish the purged model and export state
    // before cancelling the attempt can invoke presentation callbacks.
    if (!deferBarrier) barrier.reset();
    for (const owner of owners) {
      if (generation === undefined || owner.intent?.generation === generation)
        clearIntent(owner);
      owner.blocks.clear();
      owner.pruned = undefined;
      owner.accepted = owner.refused = owner.capacity = undefined;
      retention.dropGlobal(owner.key);
    }
  }

  return {
    registerView,
    demandViewport: (viewport: PretableRemoteViewport) =>
      demand(direct, viewport),
    retry: () => retry(direct),
    summaryScopes: () =>
      new Set([...owners].flatMap((owner) => [...owner.scopes])),
    pending: reads.pending,
    prepareTransfer,
    has: (key: string) => wanted.has(key),
    focusOrder: (key: string) => focused.get(key),
    prepare: (
      candidate: PretableRemoteModelSnapshot<TRow>,
      signal: PretableRemoteSignal,
    ) => barrier.prepare(options.snapshot().generation, candidate, signal),
    revoke: barrier.revoke,
    scheduleReplay,
    prune(
      keep: (block: ModelBlock) => boolean,
      reason: "projection" | "denial" = "projection",
    ) {
      for (const owner of owners) {
        owner.pruned = undefined;
        for (const [key, block] of owner.blocks)
          if (!keep(block)) {
            if (reason === "projection") (owner.pruned ??= new Set()).add(key);
            owner.blocks.delete(key);
          }
        if (owner.focus && !owner.blocks.has(owner.focus))
          owner.focus = undefined;
        owner.projectionChanged = true;
        owner.refused = owner.capacity = undefined;
      }
      const next = union();
      if (reason === "denial") {
        // The session already owns cancellation. During its reset callback we
        // must not change the staged snapshot or dispatch before publication.
        retain(next);
        for (const key of focused.keys())
          if (!next.has(key)) focused.delete(key);
      } else sync(next);
    },
    reset,
    retire,
    // The caller has installed the accepted projection and retired A's
    // waiters. Transfer a deferred override before dispatching any reads.
    replay() {
      const generation = options.snapshot().generation;
      for (const owner of owners) {
        const intent = owner.intent;
        if (!intent) continue;
        owner.intent = { ...intent, generation };
        void demand(owner, intent.viewport, "transfer");
      }
      const next = union();
      for (const key of next.keys())
        if (!retention.cache.get(retention.visible, key)) reads.stage(key);
      sync(next);
    },
    dispose() {
      disposed = true;
      reset();
      for (const owner of owners) owner.release?.();
      owners.clear();
      budget.dispose();
    },
  };
}
