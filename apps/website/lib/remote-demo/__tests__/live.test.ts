// @vitest-environment node
import { prepareRemoteQuery } from "@pretable/core";
import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { POST } from "../../../app/api/docs/remote-live/route";
import {
  blockSize,
  capabilities,
  query,
} from "../../../content/examples/remote-live/contract";

async function send(body: object | string, status = 200) {
  const response = await POST(
    new NextRequest("https://docs.example/api/docs/remote-live", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const result = await response.json();
  expect(result.ok).toBe(status === 200);
  return result.value;
}
const root = { start: 0, end: blockSize, route: [] };
async function start() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(60000);
  const prepared = prepareRemoteQuery(query, capabilities);
  if (!prepared.ok) throw Error(prepared.error.code);
  const open = { action: "open", query, queryKey: prepared.queryKey };
  const base = await send(open);
  const target = { ...base.changes, cursor: "11" };
  const request = {
    base,
    query,
    target,
    ranges: [root],
    groups: [],
    scopes: ["all"],
  };
  vi.setSystemTime(72000);
  return { open, base, request };
}
afterEach(() => vi.useRealTimers());
it("serves the requested tick and reconciles leaves, groups and totals even after another tick", async () => {
  const { open, base, request } = await start();
  expect((await send({ action: "watch", after: "10" })).notices).toEqual([
    { kind: "changed", previous: "10", cursor: "11" },
    { kind: "changed", previous: "11", cursor: "12" },
    { kind: "caught-up", cursor: "12" },
  ]);
  const original = await send({
    action: "read",
    request: { ...base, ...root },
  });
  const child = { ...root, route: original.entries[0].route };
  const value = await send({
    action: "pull",
    request: { ...request, ranges: [root, child] },
  });
  expect(value).toMatchObject({
    kind: "verified",
    stable: true,
    base,
    session: { resultToken: "11", changes: request.target },
  });
  const [groups, leaves] = value.ranges.map((r: { range: unknown }) => r.range);
  const rates = groups.entries.map(
    (g: { aggregates: { sum: { value: number } } }) => g.aggregates.sum.value,
  );
  expect(rates[0]).toBe(
    leaves.entries[0].row.rate + leaves.entries[1].row.rate,
  );
  expect(value.summaries[0].values.sum.value).toBe(
    rates[0] + rates[1] + rates[2],
  );
  expect(rates[0]).not.toBe(original.entries[0].aggregates.sum.value);
  expect(
    await send({ action: "read", request: { ...value.session, ...child } }),
  ).toEqual(leaves);
  expect(
    await send({ action: "summary", session: value.session, scope: "all" }),
  ).toEqual(value.summaries[0]);
  const { id, route, childCount } = groups.entries[0];
  const retained = await send({
    action: "pull",
    request: {
      ...request,
      ranges: [child],
      groups: [{ id, route, childCount, ordinal: 0 }],
    },
  });
  expect(retained.groups[0].group).toEqual(groups.entries[0]);
  expect((await send(open)).sessionId).not.toBe((await send(open)).sessionId);
});
it("rejects alternate queries, unlinked versions, invalid routes and unbounded requests", async () => {
  const { open, request } = await start();
  await send({ ...open, query: { ...query, source: "private" } }, 400);
  for (const patch of [
    { target: { ...request.target, cursor: "13" } },
    { target: request.base.changes },
    { target: { ...request.target, streamId: "other" } },
    { base: { ...request.base, resultToken: "9" } },
    { ranges: [{ ...root, route: [{ columnId: "region", key: "unknown" }] }] },
    { ranges: [{ ...root, end: 1000000 }] },
    { ranges: Array(5).fill(root) },
    { groups: [{ ordinal: 0, id: "fake" }] },
    { scopes: ["filtered"] },
  ])
    await send({ action: "pull", request: { ...request, ...patch } }, 400);
  await send("{", 400);
  await send({ action: "watch", after: "0", pad: "x".repeat(16384) }, 400);
});

it("bounds replay and never skips a missed tick", async () => {
  await start();
  vi.setSystemTime(6000 * 70);
  expect((await send({ action: "watch", after: "10" })).notices).toHaveLength(
    61,
  );
  expect((await send({ action: "watch", after: "9" })).notices).toEqual([
    { kind: "gap" },
  ]);
  expect((await send({ action: "watch", after: "70" })).notices).toEqual([
    { kind: "caught-up", cursor: "70" },
  ]);
  await send({ action: "watch", after: "71" }, 400);
});
