import type { PretableRemoteViewBudget } from "./model-types";

export interface ViewCosts {
  metadataBytes: number;
  measurements: number;
  selectedIds: number;
  cellRanges: number;
}

function empty(): ViewCosts {
  return { metadataBytes: 0, measurements: 0, selectedIds: 0, cellRanges: 0 };
}

const safe = (n: number) => Number.isSafeInteger(n) && n >= 0;

/** Accounting only. The renderer owns geometry, LRU order and record access.
 * The cost index stores bytes per ID so an eviction never scans the retained set. */
export class RemoteViewBudgets {
  private total = empty();

  get usage(): Readonly<ViewCosts> {
    return this.total;
  }
  private readonly active = new Set<(close: boolean) => void>();
  private revision = 0;
  private disposed = false;

  constructor(
    private readonly measurementCap: number,
    private readonly fits: (costs: ViewCosts) => boolean,
  ) {}

  revokeIdentities() {
    // Also supersede uncharged preparations belonging to otherwise idle views.
    this.revision++;
    for (const reset of this.active) reset(false);
  }

  dispose() {
    for (const reset of this.active) reset(true);
    this.disposed = true;
  }

  create(): PretableRemoteViewBudget {
    const revision = () => this.revision;
    let closed = false;
    let bufferBytes = 0;
    let costs = empty();
    let selectionBytes = 0;
    let measured = new Map<string, number>();
    let measuredBytes = 0;
    let version = 0;
    const unavailable = () => closed || this.disposed;

    const adjust = (bytes: number, count = 0, ids = 0, ranges = 0) => {
      if (unavailable()) return false;
      const add = (value: ViewCosts): ViewCosts => ({
        metadataBytes: value.metadataBytes + bytes,
        measurements: value.measurements + count,
        selectedIds: value.selectedIds + ids,
        cellRanges: value.cellRanges + ranges,
      });
      const next = add(this.total);
      // Pure releases must always succeed, including during renderer disposal.
      if ((bytes > 0 || count > 0 || ids > 0 || ranges > 0) && !this.fits(next))
        return false;
      this.total = next;
      costs = add(costs);
      if (costs.metadataBytes) this.active.add(reset);
      else this.active.delete(reset);
      return true;
    };

    const reset = (close: boolean) => {
      if (unavailable()) return;
      adjust(
        (close ? 0 : bufferBytes) - costs.metadataBytes,
        -costs.measurements,
        -costs.selectedIds,
        -costs.cellRanges,
      );
      measured = new Map();
      selectionBytes = measuredBytes = 0;
      closed = close;
    };

    function reserve(bytes: number) {
      if (!safe(bytes) || !adjust(bytes)) return;
      bufferBytes += bytes;
      let released = false;
      return () => {
        if (!released && adjust(-bytes)) bufferBytes -= bytes;
        released = true;
      };
    }

    const prepare: PretableRemoteViewBudget["measurementBudget"]["prepare"] = (
      changes,
      removed,
      transientBytes,
    ) => {
      if (!safe(transientBytes)) return;
      const expected = version;
      const identity = revision();
      const clear = removed === "all";
      const drops = new Set(clear ? [] : removed);
      const additions = new Map<string, number>();
      let addedBytes = 0;
      for (const { id, bytes } of changes) {
        if (
          typeof id !== "string" ||
          !safe(bytes) ||
          bytes < id.length * 2 ||
          additions.has(id)
        )
          return;
        // The renderer includes ID storage and geometry. Add the cost index entry.
        const charge = bytes + 64;
        addedBytes += charge;
        additions.set(id, charge);
        if (!clear) drops.add(id);
      }
      // External model disposal can precede the renderer's final cleanup.
      const cleanup = clear && !additions.size && !transientBytes;
      if (
        version !== expected ||
        identity !== revision() ||
        (unavailable() && !cleanup)
      )
        return;
      let removedCount = clear ? measured.size : 0;
      let removedBytes = clear ? measuredBytes : 0;
      for (const id of drops) {
        const bytes = measured.get(id);
        if (bytes !== undefined) {
          removedCount++;
          removedBytes += bytes;
        }
      }
      const reserved = addedBytes + transientBytes;
      const delta = additions.size - removedCount;
      const extra = Math.max(0, delta);
      if (!safe(reserved) || (!cleanup && !adjust(reserved, extra))) return;
      let done = false;
      const cancel = () => {
        // Revocation has already released all speculative and retained costs.
        if (!done && !cleanup && identity === revision())
          adjust(-reserved, -extra);
        done = true;
      };
      return {
        cancel,
        commit() {
          if (
            done ||
            identity !== revision() ||
            expected !== version ||
            (unavailable() && !cleanup)
          ) {
            cancel();
            return false;
          }
          done = true;
          if (unavailable()) return true;
          // Everything needed for commit was charged at prepare. Only release
          // old entries, speculative paths and unused cardinality here.
          adjust(-removedBytes - transientBytes, delta - extra);
          if (clear) measured = new Map();
          else for (const id of drops) measured.delete(id);
          for (const [id, bytes] of additions) measured.set(id, bytes);
          measuredBytes += addedBytes - removedBytes;
          version++;
          return true;
        },
      };
    };

    return {
      get identityRevision() {
        return revision();
      },
      projectionBudget: { reserve },
      viewportBudget: { reserve },
      measurementCap: this.measurementCap,
      measurementBudget: { prepare },
      setSelection(ids, ranges, bytes) {
        if (
          !safe(ids) ||
          !safe(ranges) ||
          !safe(bytes) ||
          ((ids || ranges) && !bytes)
        )
          return false;
        if (
          !adjust(
            bytes - selectionBytes,
            0,
            ids - costs.selectedIds,
            ranges - costs.cellRanges,
          )
        )
          return false;
        selectionBytes = bytes;
        return true;
      },
      dispose: () => reset(true),
    };
  }
}
