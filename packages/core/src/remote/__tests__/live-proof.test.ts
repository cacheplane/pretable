import { describe, expect, it } from "vitest";
import { captureLiveSteps, validateLiveSteps } from "../live-proof";
import { ResponseCapacityError, wireBytes } from "../wire-cost";
import {
  europe,
  materializeOrders,
  north,
  orderQuery,
  proveOrders,
  type Version,
} from "./fixtures/live-orders";

function finish<T>(steps: Generator<void, T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}
const root = { route: [], start: 0, end: 2 };
const desks = { route: europe, start: 0, end: 2 };
const leaves = { route: north, start: 0, end: 2 };
function capture(from: Version, to: Version, intervals = [root, leaves]) {
  const a = materializeOrders(from);
  return finish(
    captureLiveSteps({
      query: orderQuery,
      base: a.watched,
      target: materializeOrders(to).watched.changes,
      ranges: intervals.map(a.read),
      groups: a.groups,
      scopes: new Set(["filtered", "all"] as const),
    }),
  );
}
function verified<T extends { kind: string }>(
  value: T,
): Extract<T, { kind: "verified" }> {
  if (value.kind !== "verified") throw Error("expected verified transition");
  return value as Extract<T, { kind: "verified" }>;
}

describe("bounded live proof", () => {
  it.each([
    ["A", "B", 80, 120],
    ["B", "C", 80, 125],
    ["A", "C", 80, 125],
  ] as const)(
    "rebuilds %s at %s, including evicted parent aggregates",
    (from, to, filtered, all) => {
      const input = capture(from, to);
      const response = verified(proveOrders(input.request));
      const prepared = verified(
        finish(validateLiveSteps(input, response, wireBytes(response))),
      );
      const fresh = materializeOrders(to);
      expect(prepared.session).toEqual(fresh.watched);
      expect(prepared.ranges).toEqual([root, leaves].map(fresh.read));
      expect(prepared.summaries.map((s) => s.values.sum)).toMatchObject([
        { value: filtered },
        { value: all },
      ]);
      expect(prepared.groups.map((g) => g.group)).toEqual(
        input.request.groups.map((g) => fresh.records.get(g.id)),
      );
      expect(prepared.validator.retention()).toMatchObject({
        nodes: 4,
        summaries: 2,
      });
      expect(
        prepared.validator.acceptRange(fresh.read(desks), fresh.read(desks)).ok,
      ).toBe(true);
      expect(input.ranges).toEqual(
        [root, leaves].map(materializeOrders(from).read),
      );
      expect(Object.isFrozen(prepared.ranges[1]!.entries)).toBe(true);
      if (from === "B") {
        expect(prepared.ranges[1]).not.toBe(input.ranges[1]);
        expect(prepared.ranges[1]!.entries).toBe(input.ranges[1]!.entries);
      }
    },
  );
  it.each(["North", "Europe"])(
    "rejects a changed leaf count on retained %s",
    (label) => {
      const input = capture("A", "B", [leaves]);
      const response = verified(proveOrders(input.request));
      const groups = response.groups.map((item) =>
        item.group.label === label
          ? { ...item, group: { ...item.group, leafCount: 999 } }
          : item,
      );
      expect(() =>
        finish(validateLiveSteps(input, { ...response, groups }, 1e6)),
      ).toThrow();
    },
  );
  it.each([
    ["A", "B", false],
    ["A", "B", true],
    ["B", "C", true],
  ] as const)(
    "checks %s to %s group values through block eviction (resident %s)",
    (from, to, resident) => {
      const input = capture(
        from,
        to,
        resident ? [root, desks, leaves] : [root, leaves],
      );
      const proof = verified(
        finish(validateLiveSteps(input, proveOrders(input.request), 1e6)),
      );
      const fresh = materializeOrders(to).read(desks);
      const entries = fresh.entries.map((node) => {
        if (node.kind !== "group" || node.label !== "North") return node;
        const sum = node.aggregates.sum!;
        if (sum.state !== "ready") throw Error("expected complete sum");
        expect(sum.value).toBe(35);
        return { ...node, aggregates: { sum: { ...sum, value: 999 } } };
      });
      const changed = { ...fresh, entries };
      const { validator } = proof;
      if (resident) validator.releaseRange(desks.route, desks.start, desks.end);
      validator.retainTopology([...input.groups.values()], input.groups);
      expect(validator.acceptRange(fresh, changed)).toEqual({
        ok: false,
        error: { code: "consistency" },
      });
      expect(validator.acceptRange(fresh, fresh).ok).toBe(true);
      validator.releaseRange(desks.route, desks.start, desks.end);
      expect(validator.acceptRange(fresh, changed).ok).toBe(false);
      validator.releaseRange(leaves.route, leaves.start, leaves.end);
      validator.retainTopology([], new Map());
      expect(validator.acceptRange(fresh, changed).ok).toBe(true);
    },
  );
  it("charges all group indexes and each distinct payload until its topology is lost", () => {
    const input = capture("A", "B", [root, desks, leaves]);
    const proof = verified(
      finish(validateLiveSteps(input, proveOrders(input.request), 1e6)),
    );
    const { validator } = proof;
    const records = proof.ranges
      .flatMap((r) => r.entries.filter((node) => node.kind === "group"))
      .concat(proof.groups.map((record) => record.group));
    expect(records.length).toBe(input.groups.size);
    let bytes = 0;
    for (const group of records) {
      const full = validator.groupEvidenceBytes(group.id);
      const shared = validator.groupEvidenceBytes(group.id, group);
      expect(shared).toBeGreaterThan(2 * group.id.length);
      expect(full - shared).toBe(2 * wireBytes(group));
      expect(validator.groupEvidenceBytes(group.id, { ...group })).toBe(full);
      bytes += full;
    }
    expect(proof.groupEvidenceBytes).toBe(bytes);
    validator.retainTopology([], new Map());
    for (const group of records)
      expect(validator.groupEvidenceBytes(group.id)).toBe(0);
  });
  it("rejects a retained group moved to an uncached sibling position", () => {
    const input = capture("A", "B");
    const proof = verified(
      finish(validateLiveSteps(input, proveOrders(input.request), 1e6)),
    );
    const fresh = materializeOrders("B").read(desks);
    const retained = new Map(input.groups);
    retained.delete(String(fresh.entries[1]!.id));
    proof.validator.retainTopology([...retained.values()], retained);
    const moved = { ...fresh, start: 1, entries: [fresh.entries[0]!] };
    expect(proof.validator.acceptRange(moved, moved)).toEqual({
      ok: false,
      error: { code: "consistency" },
    });
  });
  it("refuses an equal-count reorder outside the only requested interval", () => {
    const input = capture("C", "D", [{ ...root, start: 1 }]);
    const request = { ...input.request, groups: [] };
    expect(materializeOrders("C").read(request.ranges[0]!).entries).toEqual(
      materializeOrders("D").read(request.ranges[0]!).entries,
    );
    expect(
      finish(
        validateLiveSteps({ ...input, request }, proveOrders(request), 1000),
      ),
    ).toEqual({ kind: "refused", reason: "structural" });
  });
  it("bounds and yields validation without changing the prior frame", () => {
    const input = capture("A", "B");
    const response = proveOrders(input.request);
    expect(() =>
      finish(validateLiveSteps(input, response, wireBytes(response) - 1)),
    ).toThrow(ResponseCapacityError);
    const steps = validateLiveSteps(input, response, wireBytes(response));
    expect(steps.next().done).toBe(false);
    expect(input.ranges[1]).toEqual(materializeOrders("A").read(leaves));
  });
  it("protects the captured cursor from provider mutation", () => {
    const { request } = capture("A", "B");
    expect(Object.isFrozen(request.target)).toBe(true);
    expect(Object.isFrozen(request.base.changes)).toBe(true);
  });
  it("cannot share a partial aggregate even with an unchanged confirmation", () => {
    const input = capture("B", "C");
    const response = proveOrders(input.request);
    const [first, second] = input.ranges;
    const entries = first!.entries.map((node) =>
      node.kind === "group"
        ? {
            ...node,
            aggregates: {
              sum: { ...node.aggregates.sum!, state: "unavailable" as const },
            },
          }
        : node,
    );
    const partial = { ...input, ranges: [{ ...first!, entries }, second!] };
    expect(() => finish(validateLiveSteps(partial, response, 1e6))).toThrow();
  });
  it("requires the exact watched base, target, whole-result guarantee and fresh resource", () => {
    const input = capture("A", "B");
    const response = verified(proveOrders(input.request));
    const { base, session } = response;
    for (const change of [
      { stable: false },
      { base: { ...base, changes: session.changes } },
      { base: { ...base, resultToken: session.resultToken } },
      { session: { ...session, sessionId: base.sessionId } },
      {
        session: {
          ...session,
          changes: { ...session.changes, streamId: "elsewhere" },
        },
      },
      { session: { ...session, changes: base.changes } },
      { session: { ...session, rootCount: 3 } },
      { session: { ...session, queryKey: "other" } },
      { kind: "refused", reason: "structural" },
    ])
      expect(() =>
        finish(
          validateLiveSteps(
            input,
            { ...response, ...change } as typeof response,
            1e6,
          ),
        ),
      ).toThrow();
  });
  it("rejects missing, extra and duplicate evidence in every collection", () => {
    const input = capture("A", "B");
    const response = verified(proveOrders(input.request));
    for (const key of ["ranges", "groups", "summaries"] as const) {
      const list = response[key];
      for (const value of [
        list.slice(1),
        [...list, list[0]],
        [list[1], ...list.slice(1)],
      ])
        expect(() =>
          finish(validateLiveSteps(input, { ...response, [key]: value }, 1e6)),
        ).toThrow();
    }
  });
  it("rejects ordinal, payload, definition, provenance and completeness errors", () => {
    const input = capture("A", "B");
    const response = verified(proveOrders(input.request));
    const { groups, ranges, summaries } = response;
    const first = groups[0]!;
    const group = first.group;
    const summary = summaries[0]!;
    const range = materializeOrders("B").read(leaves);
    const partial = { sum: { ...summary.values.sum, completeness: "partial" } };
    const incomplete = { ...range };
    Reflect.deleteProperty(incomplete, "rootCount");
    for (const change of [
      { ranges: [ranges[0], { kind: "replace", range: incomplete }] },
      ...[
        { entries: [...range.entries].reverse() },
        { end: 3 },
        { scope: "all" },
        { resultToken: "A" },
        { entries: [{ kind: "leaf", id: "a", row: [] }, range.entries[1]] },
      ].map((fields) => ({
        ranges: [
          ranges[0],
          { kind: "replace", range: { ...range, ...fields } },
        ],
      })),
      ...[
        { childCount: 9 },
        { aggregates: partial },
        { aggregates: {} },
        { route: [] },
      ].map((fields) => ({
        groups: [
          { ...first, group: { ...group, ...fields } },
          ...groups.slice(1),
        ],
      })),
      { groups: [{ ...first, ordinal: 1 }, ...groups.slice(1)] },
      ...[
        { completeness: "partial" },
        { values: partial },
        { sessionId: "wrong" },
        {
          values: {
            sum: { ...summary.values.sum, aggregateDefinitionKey: "other" },
          },
        },
      ].map((fields) => ({
        summaries: [{ ...summary, ...fields }, summaries[1]],
      })),
    ])
      expect(() =>
        finish(
          validateLiveSteps(
            input,
            { ...response, ...change } as typeof response,
            1e6,
          ),
        ),
      ).toThrow();
  });
});
