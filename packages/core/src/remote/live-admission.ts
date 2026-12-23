import { cacheRecordMetadata, type CacheRecord } from "./cache";
import type { VerifiedLiveProof } from "./live-proof";
import type { ModelGroup, ModelRetention } from "./model-retention";
import { wireBytes, wireBytesSteps } from "./wire-cost";
import type {
  PretableRemoteGroup,
  PretableRemoteRange,
  PretableRemoteWatchedSession,
} from "./types";

export function watchRecord(
  generation: number,
  session: PretableRemoteWatchedSession,
): CacheRecord {
  return {
    scope: -1,
    key: "watch:" + generation,
    kind: "external",
    value: undefined,
    metadataBytes: 4096 + wireBytes(session),
  };
}

// The same credit covers the private projection before installation and the
// old projection afterwards. The immutable topology and sparse index are shared.
export function reserveLiveMetadata<TRow extends object>(
  retention: ModelRetention<TRow>,
) {
  const budget = retention.cache.views.create();
  let reserved = 0;
  function ensure(bytes: number) {
    if (bytes <= reserved) return;
    if (!budget.projectionBudget.reserve(bytes - reserved))
      throw new RangeError("Live metadata capacity");
    reserved = bytes;
  }
  function visibleCost() {
    let bytes = 64;
    for (const record of retention.records.values())
      if (record.scope === retention.visible)
        bytes += cacheRecordMetadata(record);
    return bytes;
  }
  // Charge the outbound interval descriptors and retained group addresses
  // independently from the response, even after transport cancellation.
  let request = 2048;
  for (const record of retention.records.values()) {
    if (record.scope !== retention.visible) continue;
    if (record.kind === "payload") request += 128 + 4 * record.key.length;
    if (record.kind === "topology") request += 128 + 2 * record.key.length;
  }
  ensure(request + visibleCost());
  return {
    cover(bytes: number) {
      ensure(request + Math.max(visibleCost(), bytes));
    },
    release: budget.dispose,
  };
}

export interface LiveRecords {
  records: CacheRecord[];
  shared: ReadonlySet<unknown>;
  metadata: number;
  ingress: number;
}

/** Plan value ownership while holding the serialized copy workspace. All
 * costs and user sizing hooks run before views prepare or the cache commits. */
export function* liveRecordsSteps<TRow extends object, TColumns>(
  retention: ModelRetention<TRow>,
  generation: number,
  proof: VerifiedLiveProof<TRow, TColumns>,
): Generator<void, LiveRecords> {
  const records: CacheRecord[] = [];
  const previous = new Map<string, CacheRecord>();
  const shared = new Set<unknown>();
  const residents = new Map<string, PretableRemoteGroup>();
  let retired = 0,
    staged = 0,
    metadata = 64;
  const add = (record: CacheRecord) => {
    records.push(record);
    metadata += cacheRecordMetadata(record);
  };
  for (const record of retention.records.values()) {
    yield;
    if (record.scope === generation - 1) previous.set(record.key, record);
  }
  for (const range of proof.ranges) {
    const bytes = retention.options.estimateResponseBytes
      ? undefined
      : yield* wireBytesSteps(range);
    const record = retention.responseRecord(generation, range, false, bytes);
    const old = previous.get(record.key);
    if (!old) throw new Error("Remote coverage changed");
    if ((old.value as PretableRemoteRange<TRow>).entries === range.entries)
      shared.add(range);
    else {
      retired += old.bytes!;
      staged += record.bytes!;
    }
    for (const node of range.entries) {
      yield;
      if (node.kind === "group") residents.set(node.id, node);
    }
    add(record);
  }
  for (const summary of proof.summaries)
    add(retention.responseRecord(generation, summary, false));
  for (const record of previous.values()) {
    yield;
    if (record.kind === "payload" || record.key.startsWith("summary:"))
      continue;
    if (record.key === "session") {
      add({
        ...record,
        scope: generation,
        value: proof.session,
        metadataBytes: 2 * wireBytes(proof.session),
      });
    } else if (record.kind === "topology" && record.value) {
      const group = record.value as ModelGroup;
      const evidenceBytes = proof.validator.groupEvidenceBytes(
        group.id,
        residents.get(group.id),
      );
      add({
        ...record,
        scope: generation,
        evidenceBytes,
        metadataBytes:
          record.metadataBytes! - (record.evidenceBytes ?? 0) + evidenceBytes,
      });
    } else add({ ...record, scope: generation });
  }
  return { records, shared, metadata, ingress: Math.max(staged, retired) };
}

/** A response can displace several older blocks. Keep the per-lease bound,
 * and roll back all parts together on refusal. */
export function reserveLiveIngress<TRow extends object>(
  retention: ModelRetention<TRow>,
  bytes: number,
) {
  const { cache } = retention;
  const leases: object[] = [];
  const release = () => {
    for (const lease of leases) cache.releaseIngress(lease);
    leases.length = 0;
  };
  while (bytes > 0) {
    const size = Math.min(bytes, cache.limits.responseBytes);
    const lease = cache.reserveIngress(size);
    if (!lease) {
      release();
      throw new RangeError("Live payload capacity");
    }
    leases.push(lease);
    bytes -= size;
  }
  return release;
}
