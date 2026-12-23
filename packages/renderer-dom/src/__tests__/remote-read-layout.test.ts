import { expect, it } from "vitest";
import type {
  PretableRemoteModelSnapshot,
  PretableRemoteNode,
  PretableRemoteSlot,
} from "@pretable/core";
import {
  createRowHeightIndex,
  readLayout,
} from "@pretable-internal/layout-core";
import * as remote from "../index";
type Row = { value: string };
function snapshot(
  count: number,
  loaded: [number, PretableRemoteNode<Row>][],
  generation = 1,
  status: "unloaded" | "loading" = "unloaded",
): PretableRemoteModelSnapshot<Row> {
  const nodes = new Map(loaded);
  return {
    status: { state: "idle" },
    generation,
    rootCount: count,
    displayCount: count,
    residentCount: loaded.length,
    residentLeafCount: loaded.length,
    residentGroupCount: 0,
    readSlot(index): PretableRemoteSlot<Row> | undefined {
      return index < 0 || index >= count
        ? undefined
        : nodes.has(index)
          ? { kind: "loaded", node: nodes.get(index)! }
          : { kind: status, route: [], ordinal: index };
    },
    loadedEntries: () => loaded.map(([index, node]) => ({ index, node })),
    getSummary: () => ({ state: "unavailable" }),
  };
}
const leaf = (id: string | number): PretableRemoteNode<Row> => ({
  kind: "leaf",
  id,
  row: { value: String(id) },
});
function accept(
  adapter: remote.RemoteLayoutAdapter<Row>,
  next: PretableRemoteModelSnapshot<Row>,
) {
  const pending = adapter.prepare(next);
  while (!pending.advance(8)) {
    /* scheduled by host in production */
  }
  expect(pending.commit()).toBe(true);
}
it("shares materialized geometry with local and manual readers at nonzero offsets", () => {
  expect(remote.RemoteLayoutAdapter).toBeTypeOf("function");
  const adapter = new remote.RemoteLayoutAdapter<Row>({
    estimate: 20,
    measurementCap: 10,
  });
  accept(
    adapter,
    snapshot(100, [
      [50, leaf("a")],
      [51, leaf("b")],
      [52, leaf("c")],
    ]),
  );
  adapter.setViewport({ scrollTop: 1025, viewportHeight: 30, overscan: 0 });
  const metrics = createRowHeightIndex({
    defaultHeight: 20,
    getKey: (key: number) => key,
    rows: [0, 1, 2].map((key) => ({ key })),
  });
  const manual = readLayout({
    rowMetrics: metrics,
    leadingHeight: 1000,
    trailingHeight: 940,
    scrollTop: 1025,
    viewportHeight: 30,
    overscan: 0,
    readRange: (a, b) => ["a", "b", "c"].slice(a, b),
  });
  const local = readLayout({
    rowMetrics: metrics,
    scrollTop: 25,
    viewportHeight: 30,
    overscan: 0,
    readRange: (a, b) => ["a", "b", "c"].slice(a, b),
  });
  expect(adapter.getState().rows.map((r) => [r.top, r.height])).toEqual(
    manual.rows.map((r) => [r.top, r.height]),
  );
  expect(local.rows.map((r) => [r.top + 1000, r.height])).toEqual(
    manual.rows.map((r) => [r.top, r.height]),
  );
  expect(adapter.getState().scrollTop).toBe(1025);
});
it("publishes metadata and sparse geometry together and retains typed business identity", () => {
  expect(remote.RemoteLayoutAdapter).toBeTypeOf("function");
  const adapter = new remote.RemoteLayoutAdapter<Row>({
    estimate: 20,
    measurementCap: 10,
  });
  const original = snapshot(100000000, [
    [0, leaf(1)],
    [1, leaf("1")],
  ]);
  accept(adapter, original);
  adapter.setViewport({ scrollTop: 0, viewportHeight: 60, overscan: 0 });
  const before = adapter.getState();
  expect(before.rows[0]!.value.businessKey).not.toBe(
    before.rows[1]!.value.businessKey,
  );
  expect(before.rows[2]!.value.businessKey).toBeUndefined();
  const pending = adapter.prepare(
    snapshot(
      100000000,
      [
        [0, leaf(1)],
        [1, leaf("1")],
      ],
      1,
      "loading",
    ),
  );
  expect(adapter.getState()).toBe(before);
  while (!pending.advance(1)) {
    expect(adapter.getState()).toBe(before);
  }
  expect(pending.commit()).toBe(true);
  expect(adapter.getState().rows[2]!.value.presentationKey).toBe(
    before.rows[2]!.value.presentationKey,
  );
  expect(adapter.getState().rows[2]!.value.slot.kind).toBe("loading");
  expect(before.rows[2]!.value.slot.kind).toBe("unloaded");
  adapter.reveal(99999999);
  expect(adapter.getState().scrollTop).toBe(1999999940);
  expect(adapter.getState().rows.at(-1)!.top).toBe(1999999980);
});
it("retains identity heights across collapse/refetch and explicitly reports missing anchors", () => {
  expect(remote.RemoteLayoutAdapter).toBeTypeOf("function");
  const adapter = new remote.RemoteLayoutAdapter<Row>({
    estimate: 20,
    measurementCap: 10,
  });
  accept(
    adapter,
    snapshot(100, [
      [10, leaf("a")],
      [11, leaf("b")],
    ]),
  );
  adapter.setViewport({ scrollTop: 207, viewportHeight: 40, overscan: 0 });
  const a = adapter.getState().rows[0]!.value.businessKey!;
  adapter.measureBatch([{ id: a, height: 45 }]);
  expect(adapter.getState().scrollTop).toBe(207);
  accept(
    adapter,
    snapshot(50, [
      [5, leaf("a")],
      [6, leaf("b")],
    ]),
  );
  expect(adapter.getState().scrollTop).toBe(107);
  expect(adapter.getState().rows[0]!.height).toBe(45);
  accept(adapter, snapshot(50, [[6, leaf("b")]]));
  expect(adapter.getState().anchor).toBe("unavailable");
  expect(adapter.getState().rows[0]!.height).toBe(20);
  accept(
    adapter,
    snapshot(50, [
      [5, leaf("a")],
      [6, leaf("b")],
    ]),
  );
  expect(adapter.getState().rows[0]!.height).toBe(45);
  adapter.invalidateMeasurements(); // width or theme changed
  expect(adapter.getState().rows[0]!.height).toBe(20);
  expect(adapter.getState().scrollTop).toBe(107);
});

it("resets reused identities across result generations and disposes both budget owners", () => {
  const charges = new Map<string, number>();
  let reservations = 0;
  const adapter = new remote.RemoteLayoutAdapter<Row>({
    estimate: 20,
    measurementCap: 10,
    measurementBudget: {
      prepare(changes, removed) {
        return {
          commit() {
            if (removed === "all") charges.clear();
            else for (const id of removed) charges.delete(id);
            for (const item of changes) charges.set(item.id, item.bytes);
            return true;
          },
          cancel() {},
        };
      },
    },
    projectionBudget: {
      reserve() {
        reservations++;
        return () => {
          reservations--;
        };
      },
    },
  });
  accept(adapter, snapshot(10, [[0, leaf("a")]]));
  const key = adapter.getState().rows[0]!.value.businessKey!;
  adapter.measureBatch([{ id: key, height: 70 }]);
  expect(charges.size).toBe(1);
  expect(reservations).toBe(1);
  accept(adapter, snapshot(10, [[0, leaf("a")]], 2));
  expect(adapter.getState().rows[0]!.height).toBe(20);
  expect(charges.size).toBe(0);
  expect(reservations).toBe(1);
  adapter.dispose();
  adapter.dispose();
  expect(reservations).toBe(0);
  expect(adapter.getState().rows).toEqual([]);
  expect(adapter.getState().snapshot).toBeUndefined();
});
it("refuses candidate ranks without changing the last committed geometry", () => {
  let admit = true,
    reservations = 0;
  const adapter = new remote.RemoteLayoutAdapter<Row>({
    estimate: 20,
    measurementCap: 10,
    projectionBudget: {
      reserve() {
        if (!admit) return undefined;
        reservations++;
        return () => {
          reservations--;
        };
      },
    },
  });
  accept(adapter, snapshot(100, [[0, leaf("a")]]));
  const previous = adapter.getState();
  admit = false;
  const refused = adapter.prepare(snapshot(100, [[50, leaf("b")]]));
  while (!refused.advance(1)) {
    /* bounded */
  }
  expect(refused.commit()).toBe(false);
  expect(adapter.getState()).toBe(previous);
  expect(reservations).toBe(1);
  admit = true;
  const stale = adapter.prepare(snapshot(100, [[1, leaf("a")]]));
  while (!stale.advance(1)) {
    /* bounded */
  }
  adapter.measureBatch([
    { id: previous.rows[0]!.value.businessKey!, height: 30 },
  ]);
  expect(stale.commit()).toBe(false);
  expect(adapter.getState().rows[0]!.height).toBe(30);
  expect(reservations).toBe(1);
});

it("keeps geometry when shared metric admission refuses a prepared projection", () => {
  let allow = true;
  const adapter = new remote.RemoteLayoutAdapter<Row>({
    estimate: 20,
    measurementCap: 10,
    measurementBudget: {
      prepare() {
        return allow ? { commit: () => true, cancel() {} } : undefined;
      },
    },
  });
  accept(adapter, snapshot(20, [[0, leaf("a")]]));
  const before = adapter.getState();
  allow = false;
  const pending = adapter.prepare(snapshot(30, [[0, leaf("a")]]));
  while (!pending.advance(2)) {
    /* bounded */
  }
  expect(pending.commit()).toBe(false);
  expect(adapter.getState()).toBe(before);
});

it("anchors to the accepted session through stale replacement and resets on new acceptance", () => {
  const adapter = new remote.RemoteLayoutAdapter<Row>({
    estimate: 20,
    measurementCap: 10,
  });
  const ready = {
    ...snapshot(100, [[0, leaf("a")]]),
    status: {
      state: "ready" as const,
      session: {
        queryKey: "q1",
        sessionId: "s1",
        resultToken: "v1",
        rootCount: 100,
      },
    },
  };
  accept(adapter, ready);
  const key = adapter.getState().rows[0]!.value.businessKey!;
  adapter.measureBatch([{ id: key, height: 70 }]);
  const presentation = adapter.getState().rows[0]!.value.presentationKey;
  const stale = {
    ...ready,
    generation: 2,
    status: { ...ready.status, state: "stale" as const },
  };
  accept(adapter, stale);
  expect(adapter.getState().rows[0]!.height).toBe(70);
  expect(adapter.getState().rows[0]!.value.presentationKey).toBe(presentation);
  accept(adapter, {
    ...ready,
    generation: 2,
    status: {
      state: "ready",
      session: { ...ready.status.session, sessionId: "s2", resultToken: "v2" },
    },
  });
  expect(adapter.getState().rows[0]!.height).toBe(20);
});

it("namespaces groups, typed leaf IDs and signed-zero status addresses", () => {
  const group: PretableRemoteNode<Row> = {
    kind: "group",
    id: "1",
    route: [],
    label: "group",
    childCount: 0,
    aggregates: {},
  };
  const keys = [group, leaf("1"), leaf(1), leaf(0), leaf(-0)].map(
    remote.remoteLayoutNodeKey,
  );
  expect(new Set(keys).size).toBe(5);
  const adapter = new remote.RemoteLayoutAdapter<Row>({
    estimate: 20,
    measurementCap: 10,
  });
  accept(adapter, {
    ...snapshot(2, []),
    readSlot(index) {
      return {
        kind: "unloaded",
        route: [{ columnId: "value", key: index === 0 ? -0 : 0 }],
        ordinal: 5,
      };
    },
  });
  expect(adapter.getState().rows[0]!.value.presentationKey).not.toBe(
    adapter.getState().rows[1]!.value.presentationKey,
  );
});

it("anchors shared-budget measurement eviction and clamps viewport resize", () => {
  const adapter = new remote.RemoteLayoutAdapter<Row>({
    estimate: 20,
    measurementCap: 10,
  });
  accept(
    adapter,
    snapshot(100, [
      [0, leaf("above")],
      [50, leaf("anchor")],
    ]),
  );
  const above = adapter.getState().rows[0]!.value.businessKey!;
  adapter.measureBatch([{ id: above, height: 60 }]);
  adapter.setViewport({ scrollTop: 1047, viewportHeight: 100, overscan: 0 });
  expect(adapter.getState().rows[0]!.value.slot).toMatchObject({
    kind: "loaded",
    node: { id: "anchor" },
  });
  expect(adapter.evictMeasurements([above])).toBe(true);
  expect(adapter.getState().scrollTop).toBe(1007);
  expect(adapter.getState().rows[0]!.top - adapter.getState().scrollTop).toBe(
    -7,
  );
  adapter.setViewport({ scrollTop: 2000, viewportHeight: 3000, overscan: 0 });
  expect(adapter.getState().scrollTop).toBe(0);
});

it("keeps disjoint branch status addresses stable when another branch collapses", () => {
  const routeA = [{ columnId: "value", key: "a" }],
    routeB = [{ columnId: "value", key: "b" }];
  const groupA: PretableRemoteNode<Row> = {
    kind: "group",
    id: "a",
    route: routeA,
    label: "a",
    childCount: 100,
    aggregates: {},
  };
  const groupB: PretableRemoteNode<Row> = {
    kind: "group",
    id: "b",
    route: routeB,
    label: "b",
    childCount: 200,
    aggregates: {},
  };
  const branched = (expanded: boolean): PretableRemoteModelSnapshot<Row> => {
    const b = expanded ? 101 : 1;
    const base = snapshot(expanded ? 302 : 202, [
      [0, groupA],
      [b, groupB],
      [b + 150, leaf("far")],
    ]);
    return {
      ...base,
      readSlot(index) {
        const loaded = base.readSlot(index);
        if (loaded?.kind === "loaded") return loaded;
        if (index < 0 || index >= base.displayCount) return;
        return index > b
          ? { kind: "unloaded", route: routeB, ordinal: index - b - 1 }
          : { kind: "unloaded", route: routeA, ordinal: index - 1 };
      },
    };
  };
  const adapter = new remote.RemoteLayoutAdapter<Row>({
    estimate: 20,
    measurementCap: 10,
  });
  accept(adapter, branched(true));
  adapter.setViewport({ scrollTop: 3000, viewportHeight: 40, overscan: 0 });
  const before = adapter.getState().rows[0]!.value;
  expect(before.slot).toMatchObject({
    kind: "unloaded",
    route: routeB,
    ordinal: 48,
  });
  accept(adapter, branched(false));
  adapter.setViewport({ scrollTop: 1000, viewportHeight: 40, overscan: 0 });
  expect(adapter.getState().rows[0]!.value.presentationKey).toBe(
    before.presentationKey,
  );
  adapter.reveal(151);
  expect(
    adapter
      .getState()
      .rows.some(
        (row) =>
          row.value.slot.kind === "loaded" &&
          row.value.slot.node.id === "far" &&
          row.top + row.height > adapter.getState().scrollTop &&
          row.top < adapter.getState().scrollTop + 40,
      ),
  ).toBe(true);
});

it("makes already scheduled preparation harmless after disposal", () => {
  const adapter = new remote.RemoteLayoutAdapter<Row>({
    estimate: 20,
    measurementCap: 10,
  });
  const pending = adapter.prepare(snapshot(100, [[0, leaf("a")]]));
  pending.advance(1);
  adapter.dispose();
  expect(pending.advance(1)).toBe(true);
  expect(pending.commit()).toBe(false);
  expect(() => pending.cancel()).not.toThrow();
});

it("restores one same-query anchor on replacement, including delayed children", () => {
  const adapter = new remote.RemoteLayoutAdapter<Row>({
    estimate: 20,
    measurementCap: 10,
  });
  const group: PretableRemoteNode<Row> = {
    kind: "group",
    id: "Europe",
    route: [],
    label: "Europe",
    childCount: 1,
    aggregates: {},
  };
  function view(
    generation: number,
    entries: [number, PretableRemoteNode<Row>][],
    queryKey = "same",
    count = 100,
  ) {
    return {
      ...snapshot(count, entries, generation),
      getAncestorIds: (rank: number) => (rank === 11 ? ["Europe"] : []),
      status: {
        state: "ready" as const,
        session: {
          rootCount: count,
          sessionId: String(generation),
          resultToken: String(generation),
          queryKey,
        },
      },
    };
  }
  accept(
    adapter,
    view(1, [
      [10, group],
      [11, leaf("a")],
    ]),
  );
  adapter.setViewport({ scrollTop: 225, viewportHeight: 40, overscan: 0 });
  accept(adapter, view(2, [[7, group]]));
  expect(adapter.getState().scrollTop).toBe(145);
  accept(
    adapter,
    view(2, [
      [7, group],
      [8, leaf("a")],
    ]),
  );
  expect(adapter.getState().scrollTop).toBe(145);
  accept(adapter, view(3, [[13, group]]));
  expect(adapter.getState().scrollTop).toBe(265);
  accept(adapter, view(4, [], "same", 6));
  expect(adapter.getState().scrollTop).toBe(80);
  accept(adapter, view(5, [], "different"));
  expect(adapter.getState().scrollTop).toBe(0);
  accept(adapter, view(6, [], "different", 0));
  expect(adapter.getState().scrollTop).toBe(0);
  adapter.dispose();
});

it("resets old measurements on a same-token replacement but preserves them while stale", () => {
  const adapter = new remote.RemoteLayoutAdapter<Row>({
    estimate: 20,
    measurementCap: 20,
  });
  const session = {
    queryKey: "q",
    resultToken: "token",
    sessionId: "shared",
    rootCount: 100,
  };
  const first = {
    ...snapshot(100, [[0, leaf("a")]]),
    acceptedGeneration: 1,
    status: { state: "ready" as const, session },
  };
  accept(adapter, first);
  adapter.measureBatch([
    { id: remote.remoteLayoutNodeKey(leaf("a")), height: 55 },
  ]);
  accept(adapter, {
    ...first,
    generation: 2,
    status: { state: "stale", session },
  });
  expect(adapter.getState().rows[0]!.height).toBe(55);
  accept(adapter, { ...first, generation: 2, acceptedGeneration: 2 });
  expect(adapter.getState().rows[0]!.height).toBe(20);
  adapter.dispose();
});

it("admits geometry before sparse reads and charges variable presentation keys before materialization", () => {
  const charges: number[] = [];
  let reads = 0;
  const adapter = new remote.RemoteLayoutAdapter<Row>({
    estimate: 20,
    measurementCap: 1,
    reserveViewport(bytes) {
      charges.push(bytes);
      if (charges.length === 1) expect(reads).toBe(0);
      if (charges.length === 2) throw new Error("viewport denied");
      return true;
    },
  });
  const large = "x".repeat(1024);
  const candidate = adapter.prepare({
    ...snapshot(2, [[0, leaf(large)]]),
    readSlot(index) {
      reads++;
      return index === 0
        ? { kind: "loaded", node: leaf(large) }
        : {
            kind: "loading",
            ordinal: 0,
            route: [{ columnId: "a", key: large }],
          };
    },
  });
  while (!candidate.advance(32)) {
    /* host slices */
  }
  expect(() => candidate.commit()).toThrow("viewport denied");
  expect(charges[0]).toBeGreaterThanOrEqual(2 * 512);
  expect(charges[1]).toBeGreaterThanOrEqual(2 * large.length * 2);
  expect(reads).toBe(2);
  expect(adapter.getState().rows).toHaveLength(0);
  adapter.dispose();
});

it("retains a requested logical offset until the first projection and sheds only overscan on refusal", () => {
  const adapter = new remote.RemoteLayoutAdapter<Row>({
    estimate: 20,
    measurementCap: 1,
    reserveViewport(bytes) {
      return bytes <= 2048;
    },
  });
  adapter.setViewport({ scrollTop: 4000007, viewportHeight: 60, overscan: 10 });
  expect(adapter.getState().scrollTop).toBe(0);
  accept(adapter, snapshot(100000000, []));
  expect(adapter.getState().scrollTop).toBe(4000007);
  expect(adapter.getState().range).toEqual({ start: 200000, end: 200004 });
  adapter.dispose();
});

it("privately prepares a remeasured live successor using the latest top ID and offset", () => {
  const view = (generation: number, continuityId = 1) => ({
    ...snapshot(
      20,
      [
        [0, leaf("a")],
        [1, leaf("b")],
      ],
      generation,
    ),
    acceptedGeneration: generation,
    continuityId,
    status: {
      state: "ready" as const,
      session: {
        queryKey: "orders",
        rootCount: 20,
        sessionId: String(generation),
        resultToken: String(generation),
      },
    },
  });
  const adapter = () =>
    new remote.RemoteLayoutAdapter<Row>({ estimate: 20, measurementCap: 4 });
  const a = adapter();
  const b = adapter();
  accept(a, view(1));
  const key = a.getState().rows[0]!.value.businessKey!;
  const viewport = { scrollTop: 0, viewportHeight: 40, overscan: 1 };
  a.setViewport(viewport);
  a.measureBatch([{ id: key, height: 54 }]);
  b.setViewport(viewport);
  const next = b.prepare(view(2), a);
  a.setViewport({ ...viewport, scrollTop: 61 });
  while (!next.advance(4)) {
    /* host slices */
  }
  expect(next.commit()).toBe(true);
  expect(a.getState().scrollTop).toBe(61);
  expect(b.getState().scrollTop).toBe(27);
  expect(b.getState().rows[0]!.height).toBe(20);
  const presented = a.getState().rows[1]!.value.presentationKey;
  expect(b.getState().rows[1]!.value.presentationKey).toBe(presented);
  accept(b, view(3, 2));
  expect(b.getState().rows[1]!.value.presentationKey).not.toBe(presented);
  a.dispose();
  b.dispose();
});

it.each([
  [54, undefined, 40],
  [31, undefined, 30],
  [54, 6, 6],
] as const)(
  "restores a deep offset after measuring %s px unless input supersedes it at %s",
  (height, input, expected) => {
    const view = (generation: number) => ({
      ...snapshot(
        20,
        [
          [0, leaf("a")],
          [1, leaf("b")],
        ],
        generation,
      ),
      acceptedGeneration: generation,
      continuityId: 1,
      status: {
        state: "ready" as const,
        session: {
          queryKey: "orders",
          rootCount: 20,
          sessionId: String(generation),
          resultToken: String(generation),
        },
      },
    });
    const adapter = () =>
      new remote.RemoteLayoutAdapter<Row>({ estimate: 20, measurementCap: 4 });
    const a = adapter(),
      b = adapter();
    const viewport = { scrollTop: 0, viewportHeight: 40, overscan: 1 };
    a.setViewport(viewport);
    accept(a, view(1));
    const id = a.getState().rows[0]!.value.businessKey!;
    a.measureBatch([{ id, height: 54 }]);
    a.setViewport({ ...viewport, scrollTop: 40 });
    b.setViewport(viewport);
    const staged = b.prepare(view(2), a);
    while (!staged.advance(4)) {
      /* host slices */
    }
    expect(staged.commit()).toBe(true);
    expect(b.getState().scrollTop).toBe(19);
    if (input !== undefined) b.setViewport({ ...viewport, scrollTop: input });
    b.measureBatch([{ id, height }]);
    expect(b.getState().scrollTop).toBe(expected);
    a.dispose();
    b.dispose();
  },
);

it.each([undefined, 6])(
  "restores a bottom-clamped anchor when only the last row grows, unless input supersedes it at %s",
  (input) => {
    const view = (generation: number) => ({
      ...snapshot(
        3,
        [
          [0, leaf("a")],
          [1, leaf("b")],
          [2, leaf("c")],
        ],
        generation,
      ),
      acceptedGeneration: generation,
      continuityId: 1,
      status: {
        state: "ready" as const,
        session: {
          queryKey: "orders",
          rootCount: 3,
          sessionId: String(generation),
          resultToken: String(generation),
        },
      },
    });
    const viewport = { scrollTop: 0, viewportHeight: 40, overscan: 1 };
    const adapter = () =>
      new remote.RemoteLayoutAdapter<Row>({ estimate: 20, measurementCap: 3 });
    const a = adapter(),
      b = adapter();
    a.setViewport(viewport);
    accept(a, view(1));
    const id = a.getState().rows[2]!.value.businessKey!;
    a.measureBatch([{ id, height: 54 }]);
    a.setViewport({ ...viewport, scrollTop: 27 });
    expect(a.getState().scrollTop).toBe(27);
    b.setViewport(viewport);
    const staged = b.prepare(view(2), a);
    while (!staged.advance(4)) {
      /* host slices */
    }
    expect(staged.commit()).toBe(true);
    expect(b.getState().scrollTop).toBe(20);
    // React omits the anchor row because its height matches the estimate.
    b.measureBatch([{ id, height: 23 }]);
    expect(b.getState().scrollTop).toBe(23);
    if (input !== undefined) b.setViewport({ ...viewport, scrollTop: input });
    b.measureBatch([{ id, height: 54 }]);
    expect(b.getState().scrollTop).toBe(input ?? 27);
    a.dispose();
    b.dispose();
  },
);
