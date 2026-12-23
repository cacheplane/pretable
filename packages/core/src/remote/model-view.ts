import { canonicalRemoteRoute, remoteGroupId } from "./query";
import { rangeAddress } from "./validate-response";
import { readRemoteSummary } from "./summaries";
import type { RemoteSessionSnapshot, RemoteSessionView } from "./session";
import type { SparseIndex } from "./sparse-index";
import type { ModelRetention } from "./model-retention";
import type { PretableRemoteModelSnapshot } from "./model-types";
import type {
  PretableRemoteCapabilities,
  PretableRemoteQuery,
  PretableRemoteRoute,
  PretableRemoteSlot,
  PretableRemoteStatus,
} from "./types";
export interface ModelBlock {
  readonly route: PretableRemoteRoute;
  readonly start: number;
  readonly end: number;
}
/** Keep full aligned blocks even for short branches. Only the safe integer
 * limit can shorten the exclusive end shared by requests and slot keys. */
export function alignedModelBlock(
  route: PretableRemoteRoute,
  ordinal: number,
  blockSize: number,
): ModelBlock {
  const start = ordinal - (ordinal % blockSize);
  const end = start + Math.min(blockSize, Number.MAX_SAFE_INTEGER - start);
  return { route, start, end };
}

function createResidentProjection<TRow extends object>(
  index: SparseIndex | undefined,
) {
  type Range = RemoteSessionView<TRow>["ranges"][number];
  type Node = Range["entries"][number];
  const entries = new Map<string, Map<number, PretableRemoteSlot<TRow>>>();
  const loaded: { index: number; node: Node }[] = [];
  let leaves = 0,
    groupCount = 0;
  function startRange(range: Range) {
    const parent = range.route.length ? remoteGroupId(range.route) : null;
    const routeKey = canonicalRemoteRoute(range.route);
    const branch =
      entries.get(routeKey) ?? new Map<number, PretableRemoteSlot<TRow>>();
    entries.set(routeKey, branch);
    return (node: Node, offset: number) => {
      if (node.kind === "leaf") leaves++;
      else groupCount++;
      branch.set(range.start + offset, Object.freeze({ kind: "loaded", node }));
      const rank = index?.rank(parent, range.start + offset);
      if (rank !== undefined) loaded.push(Object.freeze({ index: rank, node }));
    };
  }
  function finish() {
    loaded.sort((a, b) => a.index - b.index);
    Object.freeze(loaded);
    return { entries, loaded, leaves, groupCount };
  }
  return { startRange, finish };
}

function projectResidents<TRow extends object>(
  ranges: RemoteSessionView<TRow>["ranges"],
  index: SparseIndex | undefined,
) {
  // Atomic publication cannot yield. Keep per-row suspension in live staging.
  const projection = createResidentProjection<TRow>(index);
  for (const range of ranges)
    range.entries.forEach(projection.startRange(range));
  return projection.finish();
}

/** A single projection per model. No snapshot, pending state or history is
 * cached. Summary admission may copy the array of immutable range objects. */
export class ModelViewCache<TRow extends object> {
  private current:
    | {
        generation: number;
        session: RemoteSessionView<TRow>["session"];
        groups: ModelRetention<TRow>["groups"];
        index: SparseIndex | undefined;
        ranges: RemoteSessionView<TRow>["ranges"];
        residents: ReturnType<typeof projectResidents<TRow>>;
      }
    | undefined;

  *stage(
    { generation, view }: RemoteSessionSnapshot<TRow>,
    groups: ModelRetention<TRow>["groups"],
    index: SparseIndex,
  ) {
    if (!view) throw new Error("Missing remote candidate");
    const { session, ranges } = view;
    const projection = createResidentProjection<TRow>(index);
    for (const range of ranges) {
      const add = projection.startRange(range);
      for (let offset = 0; offset < range.entries.length; offset++) {
        yield;
        add(range.entries[offset]!, offset);
      }
    }
    const residents = projection.finish();
    this.current = { generation, session, groups, index, ranges, residents };
  }

  project(
    { generation, view }: RemoteSessionSnapshot<TRow>,
    groups: ModelRetention<TRow>["groups"],
    index: SparseIndex | undefined,
  ) {
    if (!view) {
      this.current = undefined;
      return projectResidents<TRow>([], undefined);
    }
    const { session, ranges } = view;
    const previous = this.current;
    if (
      previous &&
      previous.generation === generation &&
      previous.session === session &&
      previous.groups === groups &&
      previous.index === index &&
      (previous.ranges === ranges ||
        (previous.ranges.length === ranges.length &&
          ranges.every((range, i) => range === previous.ranges[i])))
    ) {
      previous.ranges = ranges;
      return previous.residents;
    }
    const residents = projectResidents(ranges, index);
    this.current = { generation, session, groups, index, ranges, residents };
    return residents;
  }
}

export function createModelView<TRow extends object, TColumns>(
  state: RemoteSessionSnapshot<TRow>,
  retention: ModelRetention<TRow>,
  query: PretableRemoteQuery<TColumns> | undefined,
  capabilities: PretableRemoteCapabilities,
  pending: ReadonlySet<string>,
  summaryPending: ReadonlySet<string>,
  blockSize: number,
  cache = new ModelViewCache<TRow>(),
  hasQuery = false,
  projectionRevision = 0,
  continuityId?: number,
  acceptedGeneration = retention.visible,
): PretableRemoteModelSnapshot<TRow> {
  const view = state.view;
  const groups = retention.groups;
  const index = view
    ? retention.index(view.session.rootCount, groups)
    : undefined;
  const { entries, loaded, leaves, groupCount } = cache.project(
    state,
    groups,
    index,
  );
  const loading = new Set(pending);
  let status: PretableRemoteStatus;
  if (view && (state.state === "ready" || state.state === "stale"))
    status = Object.freeze({ state: state.state, session: view.session });
  else if (state.state === "error")
    status = Object.freeze({
      state: "error",
      error: state.error ?? { code: "invalid-response" as const },
    });
  else
    status = Object.freeze({
      state:
        state.state === "disposed"
          ? "disposed"
          : state.state === "idle"
            ? "idle"
            : "loading",
    });
  const summaries = Object.freeze({
    filtered: readRemoteSummary(
      query,
      capabilities,
      view?.session,
      view?.summaries ?? [],
      "filtered",
      state.errors?.["summary:filtered"],
      summaryPending.has("filtered"),
    ),
    all: readRemoteSummary(
      query,
      capabilities,
      view?.session,
      view?.summaries ?? [],
      "all",
      state.errors?.["summary:all"],
      summaryPending.has("all"),
    ),
  });
  return Object.freeze({
    status,
    generation: state.generation,
    refreshState:
      !hasQuery ||
      (state.error?.code === "unauthorized" && state.error.scope === "session")
        ? ("unavailable" as const)
        : (state.state === "stale" || state.state === "loading") &&
            !state.error &&
            !state.rootRefused
          ? ("pending" as const)
          : ("available" as const),
    ...(view ? { acceptedGeneration, continuityId } : {}),
    rootCount: view?.session.rootCount ?? 0,
    displayCount: index?.rowCount ?? 0,
    residentCount: leaves + groupCount,
    residentLeafCount: leaves,
    residentGroupCount: groupCount,
    ...(retention.capacity ? { capacity: retention.capacity } : {}),
    ...(state.error ? { error: state.error } : {}),
    readSlot(rank: number): PretableRemoteSlot<TRow> | undefined {
      const address = index?.at(rank);
      if (!address) return;
      const route =
        address.parent === null
          ? Object.freeze([])
          : groups.get(address.parent)!.route;
      const found = entries
        .get(canonicalRemoteRoute(route))
        ?.get(address.ordinal);
      if (found) return found;
      const { start, end } = alignedModelBlock(
        route,
        address.ordinal,
        blockSize,
      );
      const key = rangeAddress(route, start, end);
      const error = state.errors?.[key];
      return Object.freeze(
        error
          ? { kind: "error", route, ordinal: address.ordinal, error }
          : {
              kind: loading.has(key) ? "loading" : "unloaded",
              route,
              ordinal: address.ordinal,
            },
      );
    },
    projectionRevision,
    getRowPosition(rank: number) {
      const address = index?.at(rank);
      if (!address || !view) return;
      const { ordinal, parent } = address;
      return Object.freeze({
        ordinal,
        siblingCount:
          parent === null
            ? view.session.rootCount
            : groups.get(parent)!.childCount,
        rangeStart: ordinal - (ordinal % blockSize),
      });
    },
    getAncestorIds(rank: number) {
      const ids: string[] = [];
      let parent = index?.at(rank)?.parent;
      while (parent != null) {
        ids.push(parent);
        parent = groups.get(parent)?.parent;
      }
      return Object.freeze(ids);
    },
    loadedEntries: () => loaded.values(),
    getAggregateId: (columnId: string) =>
      view &&
      query?.aggregates.find((entry) => entry.columnId === columnId)?.id,
    getSummary: (scope: "filtered" | "all") => summaries[scope],
  });
}
