import { randomUUID } from "node:crypto";
import { isDeepStrictEqual as equal } from "node:util";
import {
  prepareRemoteQuery,
  remoteAggregateDefinitionKey,
  remoteGroupId,
  type PretableRemoteNotice,
  type PretableRemoteGroup,
  type PretableRemoteLiveResponse,
  type PretableRemoteRange,
  type PretableRemoteSummary,
  type PretableRemoteWatchedSession,
} from "@pretable/core";
import {
  blockSize,
  capabilities,
  query,
  type Station,
} from "../../content/examples/remote-live/contract";

// This public, immutable topology is the entire authorized result. No sort,
// filter, identity or route depends on rate. Only the measures use the clock.
const regions = [
  { key: "Central", stations: ["Chicago", "Dallas"] },
  { key: "East", stations: ["Boston", "New York"] },
  { key: "West", stations: ["Portland", "Seattle"] },
];
const period = 6000;
const streamId = "stations-v1";
const prepared = prepareRemoteQuery(query, capabilities);
if (!prepared.ok) throw new Error("Invalid station query");
const queryKey = prepared.queryKey;
const invalid = { ok: false, error: { code: "invalid-query" } } as const;
const ok = <T>(value: T) => ({ ok: true as const, value });
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function session(
  cursor: string,
  sessionId: string = randomUUID(),
): PretableRemoteWatchedSession {
  return {
    queryKey,
    sessionId,
    resultToken: cursor,
    rootCount: regions.length,
    changes: { streamId, cursor },
  };
}
function valid(value: unknown, latest: number): value is string {
  return (
    typeof value === "string" &&
    /^(0|[1-9]\d{0,11})$/.test(value) &&
    Number(value) <= latest
  );
}
function identify(input: unknown, latest: number) {
  if (
    !object(input) ||
    input.queryKey !== queryKey ||
    !valid(input.resultToken, latest) ||
    typeof input.sessionId !== "string" ||
    !/^[a-f0-9-]{36}$/.test(input.sessionId) ||
    input.rootCount !== regions.length
  )
    return;
  const result = session(input.resultToken, input.sessionId);
  if ("changes" in input && !equal(result.changes, input.changes)) return;
  return result;
}
function totals(value: number) {
  return {
    sum: {
      authority: "server",
      state: "ready",
      completeness: "complete",
      aggregateDefinitionKey: remoteAggregateDefinitionKey("1", "rate", "sum"),
      value,
    },
  } as const;
}

function snapshot(version: PretableRemoteWatchedSession) {
  let total = 0;
  const groups = regions.map(({ key, stations }, index) => {
    const route = [{ columnId: "region", key }];
    let subtotal = 0;
    const rows = stations.map((name, i) => {
      const rate =
        120 +
        ((Number(version.resultToken) * (7 + index * 4 + i) +
          index * 37 +
          i * 23) %
          83);
      subtotal += rate;
      return {
        kind: "leaf" as const,
        id: name,
        row: { region: key, name, rate },
      };
    });
    total += subtotal;
    const group: PretableRemoteGroup = {
      kind: "group",
      route,
      id: remoteGroupId(route),
      label: key,
      childCount: rows.length,
      leafCount: rows.length,
      aggregates: totals(subtotal),
    };
    return { group, rows };
  });
  const summary: PretableRemoteSummary = {
    ...version,
    scope: "all",
    registryVersion: "1",
    authority: "server",
    completeness: "complete",
    aggregateIds: ["sum"],
    values: totals(total),
  };
  function range(interval: unknown): PretableRemoteRange<Station> | undefined {
    if (!object(interval) || interval.start !== 0 || interval.end !== blockSize)
      return;
    const match = groups.find(({ group }) =>
      equal(group.route, interval.route),
    );
    if (!match && !equal(interval.route, [])) return;
    const entries = match?.rows ?? groups.map(({ group }) => group);
    return {
      ...version,
      route: match?.group.route ?? [],
      start: 0,
      end: blockSize,
      siblingCount: entries.length,
      entries,
    };
  }
  return { summary, range, groups };
}

export function liveDemo(
  data: Record<string, unknown> | undefined,
  now: number,
) {
  const latest = Math.floor(now / period);
  switch (data?.action) {
    case "watch": {
      const after = data.after;
      if (!valid(after, latest)) return invalid;
      const notices: PretableRemoteNotice[] = [];
      if (latest - Number(after) > 60) notices.push({ kind: "gap" });
      else {
        for (let n = Number(after); n < latest; n++) {
          notices.push({
            kind: "changed",
            previous: String(n),
            cursor: String(n + 1),
          });
        }
        notices.push({ kind: "caught-up", cursor: String(latest) });
      }
      return ok({ notices, delay: period - (now % period) + 100 });
    }
    case "open":
      return data.queryKey === queryKey && equal(data.query, query)
        ? ok(session(String(latest)))
        : invalid;
    case "read": {
      const version = identify(data.request, latest);
      const value = version && snapshot(version).range(data.request);
      return value ? ok(value) : invalid;
    }
    case "summary": {
      const version = identify(data.session, latest);
      return version && data.scope === "all"
        ? ok(snapshot(version).summary)
        : invalid;
    }
    case "pull": {
      const request = data.request;
      if (!object(request) || !equal(request.query, query)) return invalid;
      const { ranges, groups, scopes, target } = request;
      const base = identify(request.base, latest);
      if (
        !base ||
        !equal(base, request.base) ||
        !object(target) ||
        target.streamId !== streamId ||
        !valid(target.cursor, latest) ||
        Number(target.cursor) <= Number(base.resultToken) ||
        !Array.isArray(ranges) ||
        ranges.length > regions.length + 1 ||
        !Array.isArray(groups) ||
        groups.length > regions.length ||
        !(equal(scopes, []) || equal(scopes, ["all"]))
      )
        return invalid;
      const next = session(target.cursor);
      const view = snapshot(next);
      const replacements = [];
      for (const interval of ranges) {
        const range = view.range(interval);
        if (!range) return invalid;
        replacements.push({ kind: "replace" as const, range });
      }
      const retained = [];
      for (const item of groups) {
        if (
          !object(item) ||
          typeof item.ordinal !== "number" ||
          !Number.isInteger(item.ordinal)
        )
          return invalid;
        const group = view.groups[item.ordinal]?.group;
        if (
          !group ||
          group.id !== item.id ||
          item.childCount !== group.childCount ||
          !equal(item.route, group.route)
        )
          return invalid;
        retained.push({ ordinal: item.ordinal, group });
      }
      return ok<PretableRemoteLiveResponse<Station>>({
        kind: "verified",
        stable: true,
        base,
        session: next,
        ranges: replacements,
        groups: retained,
        summaries: equal(scopes, ["all"]) ? [view.summary] : [],
      });
    }
    default:
      return invalid;
  }
}
