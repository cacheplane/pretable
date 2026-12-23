import { incomingMetadataSteps } from "./incoming-metadata";
import { wireBytes } from "./wire-cost";
export { wireBytes } from "./wire-cost";
import {
  createRetentionPlan,
  type RetainedGeometry,
  type RetentionCandidate,
} from "./retention-plan";
import { RemoteCache, type CacheRecord, type CacheFailure } from "./cache";
import { canonicalRemoteRoute, remoteGroupId } from "./query";
import { rangeAddress } from "./validate-response";
import { SparseIndex, type SparseGroup } from "./sparse-index";
import type { PretableRemoteModelOptions } from "./model-types";
import type {
  PretableRemoteGroup,
  PretableRemoteRange,
  PretableRemoteRoute,
  PretableRemoteSummary,
} from "./types";

export interface ModelGroup extends SparseGroup {
  readonly leafCount?: number;
  readonly route: PretableRemoteRoute;
}
const addressKey = (r: {
  route: PretableRemoteRoute;
  start: number;
  end: number;
}) => rangeAddress(r.route, r.start, r.end);
interface RetentionInput {
  additions?: readonly CacheRecord[];
  drops?: readonly { scope: number; key: string }[];
  root?: boolean;
  expectedEpoch?: number;
  expanded?: Set<string>;
  protectedRanges?: ReadonlySet<string>;
}
type PreparedRetention<TRow extends object> = ReturnType<
  typeof createRetentionPlan<TRow>
>;
/** The cache is the sole retention authority. These maps are indexes into the
 * same frozen accepted objects; their map/key/descriptor overhead is charged.
 * Metadata-only commands reuse compatible topology. Payload changes prune the
 * bounded retained state and submit only changed records to cache validation. */
export class ModelRetention<TRow extends object> {
  readonly cache: RemoteCache;
  records = new Map<string, CacheRecord>();
  groups = new Map<string, ModelGroup>();
  expanded = new Set<string>();
  visible = 0;
  current = 0;
  capacity: CacheFailure | undefined;
  private scopes = new Set<number>();
  private incomingCredit: { generation: number; release(): void } | undefined;
  *reserveIncomingSteps(
    generation: number,
    value: PretableRemoteRange<TRow> | PretableRemoteSummary,
    ownedBytes: number,
  ): Generator<void, { key: string; release(): void } | undefined> {
    if (this.incomingCredit)
      throw new Error("Remote preparation must be exclusive");
    const metadataBytes =
      128 + (yield* incomingMetadataSteps(generation, value, ownedBytes));
    const key = "admission-stage";
    const plan = this.prepare({
      additions: [
        { scope: -1, key, kind: "external", value: undefined, metadataBytes },
      ],
    });
    if (!plan || plan.evictions.length || !plan.commit()) {
      plan?.discard();
      this.capacity = "metadata-capacity";
      return;
    }
    const credit = {
      generation,
      key,
      release: () => {
        if (this.incomingCredit !== credit) return;
        this.incomingCredit = undefined;
        if (this.records.has(this.id({ scope: -1, key }))) this.dropGlobal(key);
      },
    };
    this.incomingCredit = credit;
    return credit;
  }
  private residentGroups = new Set<string>();
  private evidence?: (id: string, resident?: PretableRemoteGroup) => number;

  private geometry: RetainedGeometry | undefined;
  private pendingPlan: ReturnType<typeof createRetentionPlan<TRow>> | undefined;
  private preparing:
    Generator<void, PreparedRetention<TRow> | undefined> | undefined;
  /** Internal ownership evidence; no candidate data escapes this diagnostic. */
  get preparationOwnership() {
    return {
      builders:
        Number(this.preparing !== undefined) +
        Number(this.pendingPlan?.hasBuilder ?? false),
      candidates: Number(this.pendingPlan?.hasCandidate ?? false),
      credits: Number(this.incomingCredit !== undefined),
    };
  }
  private invalidateCandidate() {
    this.preparing?.return(undefined);
    this.preparing = undefined;
    this.pendingPlan?.discard();
    this.pendingPlan = undefined;
  }
  private plan(state: RetentionCandidate<TRow>) {
    const plan = createRetentionPlan(
      this.cache,
      state,
      (candidate) => {
        if (candidate.records) this.records = candidate.records;
        else {
          for (const r of candidate.drops ?? [])
            this.records.delete(this.id(r));
          for (const r of candidate.additions ?? [])
            this.records.set(this.id(r), r);
        }
        this.groups = candidate.groups;
        this.residentGroups = candidate.residentGroups;
        this.expanded = candidate.expanded;
        if (this.visible !== candidate.visible) this.evidence = undefined;
        this.visible = candidate.visible;
        this.geometry = candidate.geometry;
        for (const scope of candidate.releaseScopes) this.scopes.delete(scope);
        if (this.pendingPlan === plan) this.pendingPlan = undefined;
      },
      (rootCount, groups, expanded) => this.index(rootCount, groups, expanded),
      (rootCount, groups, expanded) =>
        this.indexSteps(rootCount, groups, expanded),
    );
    this.pendingPlan = plan;
    return plan;
  }
  constructor(readonly options: PretableRemoteModelOptions) {
    this.cache = new RemoteCache(options.limits);
  }
  private id(record: Pick<CacheRecord, "scope" | "key">) {
    return JSON.stringify([record.scope, record.key]);
  }
  begin(generation: number) {
    this.invalidateCandidate();
    for (const scope of [...this.scopes])
      if (scope !== this.visible) this.close(scope);
    this.current = generation;
    if (!this.cache.openScope(generation)) {
      this.capacity = "metadata-capacity";
      return false;
    }
    this.scopes.add(generation);
    return true;
  }
  close(scope: number) {
    if (this.incomingCredit?.generation === scope)
      this.incomingCredit.release();
    this.invalidateCandidate();
    this.cache.closeScope(scope);
    this.scopes.delete(scope);
    for (const [key, record] of this.records)
      if (record.scope === scope) this.records.delete(key);
    if (this.visible === scope) {
      this.visible = 0;
      this.evidence = undefined;
      this.groups = new Map();
      this.residentGroups = new Set();
      this.geometry = undefined;
    }
  }
  clearBodies() {
    for (const scope of [...this.scopes]) this.close(scope);
  }
  clearIntent() {
    this.invalidateCandidate();
    this.expanded = new Set();
    this.geometry = undefined;
    for (const [key, record] of this.records)
      if (record.kind === "expansion") {
        this.cache.drop(-1, record.key);
        this.records.delete(key);
      }
  }
  dropGlobal(key: string) {
    this.invalidateCandidate();
    this.cache.drop(-1, key);
    this.records.delete(this.id({ scope: -1, key }));
  }
  ranges(scope = this.visible): PretableRemoteRange<TRow>[] {
    return [...this.records.values()]
      .filter((r) => r.scope === scope && r.kind === "payload")
      .map((r) => r.value as PretableRemoteRange<TRow>);
  }
  prepare(input: RetentionInput) {
    const steps = this.prepareSteps(input);
    for (;;) {
      const step = steps.next();
      if (step.done) return step.value;
    }
  }
  prepareSteps(
    input: RetentionInput,
  ): Generator<void, PreparedRetention<TRow> | undefined> {
    this.invalidateCandidate();
    const builder: Generator<void, PreparedRetention<TRow> | undefined> =
      function* (this: ModelRetention<TRow>) {
        try {
          return yield* this.buildPreparation(input);
        } finally {
          if (this.preparing === builder) this.preparing = undefined;
        }
      }.call(this);
    this.preparing = builder;
    return builder;
  }
  private *buildPreparation(
    input: RetentionInput,
  ): Generator<void, PreparedRetention<TRow> | undefined> {
    const expectedEpoch = input.expectedEpoch ?? this.cache.currentEpoch;
    if (expectedEpoch !== this.cache.currentEpoch) {
      this.capacity = "stale-plan";
      return;
    }
    // Metadata and payload protection changes preserve accepted topology.
    // A collapse that can release an orphan ancestor takes the full pruning path.
    const metadataOnly =
      !input.root &&
      (input.additions ?? []).every(
        (r) => r.kind === "external" || r.kind === "expansion",
      ) &&
      (input.drops ?? []).every((r) => {
        const kind = this.records.get(this.id(r))?.kind;
        return !kind || kind === "external" || kind === "expansion";
      }) &&
      (!input.expanded ||
        [...this.expanded].every(
          (id) => input.expanded!.has(id) || this.residentGroups.has(id),
        ));
    if (metadataOnly) {
      const additions = [...(input.additions ?? [])];
      if (input.protectedRanges) {
        for (const record of this.records.values()) {
          yield;
          if (
            record.kind === "payload" &&
            record.scope === this.visible &&
            Boolean(record.protected) !== input.protectedRanges.has(record.key)
          )
            additions.push({
              ...record,
              protected: input.protectedRanges.has(record.key),
            });
        }
      }
      const prepared = this.cache.prepare({
        records: additions,
        drops: input.drops,
        expectedEpoch,
      });
      if (prepared.ok) {
        const changed = new Set(
          [...additions, ...(input.drops ?? [])].map((r) => this.id(r)),
        );
        if (prepared.plan.evictions.every((r) => changed.has(this.id(r)))) {
          const groups = this.groups,
            expanded = input.expanded ?? this.expanded;
          return this.plan({
            cachePlan: prepared.plan,
            groups,
            residentGroups: this.residentGroups,
            expanded,
            visible: this.visible,
            releaseScopes: [],
            evictions: [],
            additions,
            drops: input.drops,
            geometry:
              this.geometry?.expanded === expanded ? this.geometry : undefined,
          });
        }
        this.cache.discard(prepared.plan);
      }
      // Pressure may evict payload together with acceptance evidence. Re-plan
      // through the shared pruning transaction, never silently drop that evidence.
    }
    const candidate = new Map(this.records);
    if (input.protectedRanges) {
      for (const [key, record] of candidate) {
        yield;
        if (
          record.kind === "payload" &&
          record.scope === this.visible &&
          Boolean(record.protected) !== input.protectedRanges.has(record.key)
        )
          candidate.set(key, {
            ...record,
            protected: input.protectedRanges.has(record.key),
          });
      }
    }
    const releaseScopes = input.root
      ? [...this.scopes].filter((scope) => scope !== this.current)
      : [];
    for (const [key, r] of candidate) {
      yield;
      if (
        releaseScopes.includes(r.scope) ||
        r.kind === "topology" ||
        r.kind === "store"
      )
        candidate.delete(key);
    }
    for (const drop of input.drops ?? []) candidate.delete(this.id(drop));
    for (const r of input.additions ?? []) candidate.set(this.id(r), r);
    const expanded = input.expanded ?? this.expanded;
    const incoming = new Set((input.additions ?? []).map((r) => this.id(r)));
    const visible = input.root ? this.current : this.visible;
    const known = input.root
      ? new Map<string, ModelGroup>()
      : new Map(this.groups);
    for (const r of input.additions ?? []) {
      if (r.kind !== "payload" || r.scope !== visible) continue;
      const range = r.value as PretableRemoteRange<TRow>;
      for (const [offset, node] of range.entries.entries()) {
        yield;
        if (node.kind === "group")
          known.set(
            node.id,
            Object.freeze({
              id: node.id,
              parent: range.route.length ? remoteGroupId(range.route) : null,
              ordinal: range.start + offset,
              route: node.route,
              childCount: node.childCount,
              ...(node.leafCount === undefined
                ? {}
                : { leafCount: node.leafCount }),
            }),
          );
      }
    }
    for (;;) {
      const groups = new Map<string, ModelGroup>();
      const retain = (id: string) => {
        if (groups.has(id)) return;
        const group = known.get(id);
        if (!group) return;
        if (group.parent !== null) retain(group.parent);
        groups.set(id, group);
      };
      const records = [...candidate.values()];
      const stores = new Map<string, PretableRemoteRoute>();
      const residents = new Map<string, PretableRemoteGroup>();
      for (const r of records) {
        if (r.kind !== "payload" || r.scope !== visible) continue;
        const range = r.value as PretableRemoteRange<TRow>;
        stores.set(canonicalRemoteRoute(range.route), range.route);
        if (range.route.length) retain(remoteGroupId(range.route));
        for (const node of range.entries) {
          yield;
          if (node.kind === "group") {
            retain(node.id);
            if (this.evidence) residents.set(node.id, node);
          }
        }
      }
      const residentGroups = new Set(groups.keys());
      for (const id of expanded) retain(id);
      if (visible) {
        records.push(
          this.records.get(
            this.id({ scope: visible, key: "topology:root" }),
          ) ?? {
            scope: visible,
            key: "topology:root",
            kind: "topology",
            value: undefined,
            metadataBytes: 64,
          },
        );
        for (const group of groups.values()) {
          yield;
          const previous = this.records.get(
            this.id({ scope: visible, key: `topology:${group.id}` }),
          );
          const evidence = input.root
            ? 0
            : (this.evidence?.(group.id, residents.get(group.id)) ?? 0);
          records.push(
            previous?.value === group &&
              (previous.evidenceBytes ?? 0) === evidence
              ? previous
              : {
                  scope: visible,
                  key: `topology:${group.id}`,
                  kind: "topology",
                  value: group,
                  metadataBytes: wireBytes(group) * 2 + evidence,
                  evidenceBytes: evidence,
                },
          );
        }
        for (const [key, route] of stores)
          records.push(
            this.records.get(
              this.id({ scope: visible, key: `store:${key}` }),
            ) ?? {
              scope: visible,
              key: `store:${key}`,
              kind: "store",
              value: route,
              metadataBytes: wireBytes(route),
              protected: true,
            },
          );
      }
      const retained = new Map<string, CacheRecord>();
      const changed: CacheRecord[] = [];
      for (const r of records) {
        yield;
        const key = this.id(r);
        retained.set(key, r);
        if (this.records.get(key) !== r) changed.push(r);
      }
      const drops: { scope: number; key: string }[] = [];
      for (const r of this.records.values()) {
        yield;
        if (!releaseScopes.includes(r.scope) && !retained.has(this.id(r)))
          drops.push({ scope: r.scope, key: r.key });
      }
      const prepared = this.cache.prepare({
        records: changed,
        drops,
        releaseScopes,
        expectedEpoch,
      });
      if (
        prepared.ok &&
        prepared.plan.evictions.some(
          (r) =>
            r.kind === "payload" &&
            retained.has(this.id(r)) &&
            retained.get(this.id(r)) === this.records.get(this.id(r)),
        )
      ) {
        for (const eviction of prepared.plan.evictions)
          if (
            eviction.kind === "payload" &&
            retained.get(this.id(eviction)) ===
              this.records.get(this.id(eviction))
          )
            candidate.delete(this.id(eviction));
        this.cache.discard(prepared.plan);
        continue;
      }
      if (prepared.ok) {
        let transferred = false;
        try {
          const evictions: PretableRemoteRange<TRow>[] = [];
          for (const r of this.records.values()) {
            yield;
            if (
              r.kind === "payload" &&
              (!retained.has(this.id(r)) || incoming.has(this.id(r)))
            )
              evictions.push(r.value as PretableRemoteRange<TRow>);
          }
          const plan = this.plan({
            cachePlan: prepared.plan,
            records: retained,
            groups,
            residentGroups,
            expanded,
            visible,
            releaseScopes,
            evictions,
          });
          transferred = true;
          return plan;
        } finally {
          if (!transferred) this.cache.discard(prepared.plan);
        }
      }

      if (
        prepared.reason === "stale-plan" ||
        prepared.reason === "invalid-cost"
      ) {
        this.capacity = prepared.reason;
        return;
      }
      const cold = [...candidate].find(
        ([key, r]) =>
          r.kind === "payload" &&
          !r.protected &&
          !this.cache.isPinned(r) &&
          !incoming.has(key),
      );
      if (!cold) {
        this.capacity = prepared.reason;
        return;
      }
      candidate.delete(cold[0]);
    }
  }
  /** Rebind the same logical topology to a new scope. No pruning, eviction or
   * replacement of model-wide intent is permitted on a verified transition. */
  prepareLive(
    generation: number,
    records: readonly CacheRecord[],
    watch: CacheRecord,
    evidence: NonNullable<ModelRetention<TRow>["evidence"]>,
    shared: ReadonlySet<unknown>,
    transfer: {
      records: readonly CacheRecord[];
      protectedRanges: ReadonlySet<string>;
    },
  ) {
    this.invalidateCandidate();
    const prior = this.visible;
    if (prior !== this.current || generation !== prior + 1) return;
    const additions = records.map((record) => {
      if (record.kind !== "payload") return record;
      const old = this.records.get(this.id({ scope: prior, key: record.key }));
      if (
        !old ||
        (shared.has(record.value) &&
          (old.value as PretableRemoteRange<TRow>).entries !==
            (record.value as PretableRemoteRange<TRow>).entries)
      )
        throw new Error("Unowned remote range");
      return { ...record, protected: transfer.protectedRanges.has(record.key) };
    });
    additions.push(watch, ...transfer.records);
    const prepared = this.cache.prepare({
      openScope: generation,
      releaseScopes: [prior],
      records: additions,
    });
    if (!prepared.ok) return;
    const { plan } = prepared;
    const replaced = new Set(transfer.records.map((record) => this.id(record)));
    if (
      plan.evictions.some(
        (record) => record.scope !== prior && !replaced.has(this.id(record)),
      )
    ) {
      this.cache.discard(plan);
      return;
    }
    const next = new Map(
      [...this.records].filter(([, r]) => r.scope !== prior),
    );
    for (const record of additions) next.set(this.id(record), record);
    return {
      valid: () => this.cache.valid(plan),
      discard: () => this.cache.discard(plan),
      commit: () => {
        if (!this.cache.commit(plan)) throw new Error("Stale live admission");
        this.records = next;
        this.scopes.delete(prior);
        this.scopes.add(generation);
        this.visible = this.current = generation;
        this.evidence = evidence;
        return this.cache.pin(generation, records);
      },
    };
  }
  responseRecord(
    generation: number,
    value: PretableRemoteRange<TRow> | PretableRemoteSummary,
    protectedRange: boolean,
    estimatedBytes?: number,
  ): CacheRecord {
    const bytes =
      estimatedBytes ??
      this.options.estimateResponseBytes?.(value) ??
      wireBytes(value);
    if (
      !Number.isSafeInteger(bytes) ||
      bytes < 0 ||
      bytes > this.cache.limits.responseBytes
    )
      throw new RangeError("response cost");
    if ("scope" in value)
      return {
        scope: generation,
        key: `summary:${value.scope}`,
        kind: "external",
        value,
        metadataBytes: bytes * 2,
      };
    return {
      scope: generation,
      key: addressKey(value),
      kind: "payload",
      value,
      entries: value.entries.length,
      bytes: bytes * 2,
      metadataBytes:
        192 +
        264 * value.entries.length +
        wireBytes(value.route) +
        16 * addressKey(value).length,
      address: {
        generation,
        route: value.route,
        start: value.start,
        end: value.end,
      },
      protected: protectedRange,
    };
  }
  private reuseIndex(
    rootCount: number,
    groups: Map<string, ModelGroup>,
    expanded: Set<string>,
  ): SparseIndex | undefined {
    const previous = this.geometry;
    if (previous?.rootCount !== rootCount || previous.groups !== groups) return;
    if (previous.expanded === expanded) return previous.index;
    const adding = expanded.size > previous.expanded.size;
    const larger = adding ? expanded : previous.expanded;
    const smaller = adding ? previous.expanded : expanded;
    if (larger.size !== smaller.size + 1) return;
    let changed: string | undefined;
    for (const id of larger) {
      if (smaller.has(id)) continue;
      if (changed !== undefined) return;
      changed = id;
    }
    if (changed !== undefined && this.residentGroups.has(changed))
      return previous.index.withExpansion(changed, adding);
  }
  private *indexSteps(
    rootCount: number,
    groups: Map<string, ModelGroup>,
    expanded: Set<string>,
  ): Generator<void, SparseIndex> {
    const reused = this.reuseIndex(rootCount, groups, expanded);
    if (reused) return reused;
    const index = new SparseIndex(rootCount, {
      maxNodes: this.cache.limits.topology,
      maxDepth: this.cache.limits.depth,
      maxExpanded: this.cache.limits.expansions,
    });
    yield* index.resolveBatchSteps(
      groups.values(),
      [...expanded].filter((id) => groups.has(id)),
    );
    return index;
  }
  index(rootCount: number, groups = this.groups, expanded = this.expanded) {
    const reused = this.reuseIndex(rootCount, groups, expanded);
    if (reused) return reused;
    const index = new SparseIndex(rootCount, {
      maxNodes: this.cache.limits.topology,
      maxDepth: this.cache.limits.depth,
      maxExpanded: this.cache.limits.expansions,
    });
    index.resolveBatch(
      groups.values(),
      [...expanded].filter((id) => groups.has(id)),
    );
    if (groups === this.groups && expanded === this.expanded)
      this.geometry = { rootCount, groups, expanded, index };
    return index;
  }
}
