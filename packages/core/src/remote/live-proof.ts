import type { ModelGroup } from "./model-retention";
import { validPositionIdentifier } from "./notification-watch";
import { remoteGroupId } from "./query";
import type {
  PretableRemoteAggregateValue,
  PretableRemoteLiveInterval,
  PretableRemoteLiveRequest,
  PretableRemoteLiveResponse,
  PretableRemotePosition,
  PretableRemoteQuery,
  PretableRemoteRange,
  PretableRemoteSummary,
  PretableRemoteWatchedSession,
} from "./types";
import {
  createResponseValidator,
  rangeAddress,
  snapshotWireSteps,
  validateSession,
} from "./validate-response";
import { equalWireSteps } from "./wire-equality";

function check(condition: unknown): asserts condition {
  if (!condition) throw new Error("invalid live proof");
}
type Scope = PretableRemoteSummary["scope"];
export interface LiveCapture<TRow extends object, TColumns> {
  readonly request: PretableRemoteLiveRequest<TColumns>;
  readonly ranges: readonly PretableRemoteRange<TRow>[];
  readonly groups: ReadonlyMap<string, ModelGroup>;
}

/** Inputs are the accepted frozen query, ranges and topology of one watched
 * result. Keep payloads private. Only send addresses outside the model. */
export function* captureLiveSteps<TRow extends object, TColumns>(input: {
  query: PretableRemoteQuery<TColumns>;
  base: PretableRemoteWatchedSession;
  target: PretableRemotePosition;
  ranges: readonly PretableRemoteRange<TRow>[];
  groups: ReadonlyMap<string, ModelGroup>;
  scopes: ReadonlySet<Scope>;
}): Generator<void, LiveCapture<TRow, TColumns>> {
  const { query, base, target, ranges, groups, scopes } = input;
  const resident = new Set<string>();
  const intervals: PretableRemoteLiveInterval[] = [];
  for (const { route, start, end, entries } of ranges) {
    yield;
    intervals.push(Object.freeze({ route, start, end }));
    for (const node of entries) {
      yield;
      if (node.kind === "group") resident.add(node.id);
    }
  }
  const retained: PretableRemoteLiveRequest<TColumns>["groups"][number][] = [];
  for (const { id, route, childCount, ordinal } of groups.values()) {
    yield;
    if (!resident.has(id))
      retained.push(Object.freeze({ id, route, childCount, ordinal }));
  }
  return {
    ranges,
    groups,
    request: Object.freeze({
      query,
      base: Object.freeze({
        ...base,
        changes: Object.freeze({ ...base.changes }),
      }),
      target: Object.freeze({ ...target }),
      ranges: Object.freeze(intervals),
      groups: Object.freeze(retained),
      scopes: Object.freeze([...scopes]),
    }),
  };
}

function* complete(
  values: Readonly<Record<string, PretableRemoteAggregateValue>>,
) {
  for (const key of Object.keys(values)) {
    yield;
    const value = values[key]!;
    check(value.state === "ready" && value.completeness === "complete");
  }
}

const address = ({ route, start, end }: PretableRemoteLiveInterval) =>
  rangeAddress(route, start, end);

/** Run in the serialized preparation queue. On failure or cancellation the
 * caller owns release of any new session, including malformed proofs. */
export function* validateLiveSteps<TRow extends object, TColumns>(
  capture: LiveCapture<TRow, TColumns>,
  response: PretableRemoteLiveResponse<TRow>,
  maxBytes: number,
) {
  const { request, groups } = capture;
  let ownedBytes = 0;
  check(Number.isSafeInteger(maxBytes) && maxBytes > 0);
  const proof = yield* snapshotWireSteps(response, maxBytes, (bytes) => {
    ownedBytes = bytes;
  });
  if (proof.kind === "refused") {
    check(
      Object.keys(proof).length === 2 &&
        (proof.reason === "structural" || proof.reason === "unavailable"),
    );
    return proof;
  }
  check(
    proof.kind === "verified" &&
      proof.stable === true &&
      Object.keys(proof).length === 7,
  );
  const { base, target, query } = request;
  check(yield* equalWireSteps(base, proof.base));
  const { changes, ...session } = proof.session;
  check(
    target.streamId === base.changes.streamId &&
      target.cursor !== base.changes.cursor &&
      validPositionIdentifier(target.cursor) &&
      (yield* equalWireSteps(changes, target)) &&
      session.sessionId !== base.sessionId &&
      session.rootCount === base.rootCount &&
      Object.keys(session).every((key) =>
        [
          "sessionId",
          "resultToken",
          "queryKey",
          "rootCount",
          "expiresAt",
        ].includes(key),
      ) &&
      validateSession(session, base.queryKey).ok,
  );
  check(
    Array.isArray(proof.ranges) &&
      proof.ranges.length === request.ranges.length,
  );
  check(
    Array.isArray(proof.groups) &&
      proof.groups.length === request.groups.length,
  );
  check(
    Array.isArray(proof.summaries) &&
      proof.summaries.length === request.scopes.length,
  );

  const validator = createResponseValidator<TRow, TColumns>(query, session);
  validator.retainTopology([], groups);
  const byAddress = new Map<string, (typeof proof.ranges)[number]>();
  for (const evidence of proof.ranges) {
    yield;
    check(
      (evidence.kind === "replace" && Object.keys(evidence).length === 2) ||
        (evidence.kind === "unchanged" && Object.keys(evidence).length === 4),
    );
    const key = address(
      evidence.kind === "replace" ? evidence.range : evidence,
    );
    check(!byAddress.has(key));
    byAddress.set(key, evidence);
  }
  let groupEvidenceBytes = 0;
  const ranges: PretableRemoteRange<TRow>[] = [];
  for (const prior of capture.ranges) {
    yield;
    const evidence = byAddress.get(address(prior));
    check(evidence);
    const { route, start, end, siblingCount, entries } = prior;
    const next =
      evidence.kind === "unchanged"
        ? Object.freeze({
            ...session,
            route,
            start,
            end,
            siblingCount,
            entries,
          })
        : yield* validator.ownedRangeSteps(
            { ...session, route, start, end },
            evidence.range,
            false,
          );
    check(
      next.rootCount === session.rootCount &&
        next.siblingCount === siblingCount &&
        next.entries.length === entries.length,
    );
    for (const [index, node] of next.entries.entries()) {
      yield;
      const before = entries[index]!;
      check(before.kind === node.kind && Object.is(before.id, node.id));
      if (node.kind === "group") {
        check(
          before.kind === "group" &&
            before.childCount === node.childCount &&
            before.leafCount === node.leafCount,
        );
        yield* complete(node.aggregates);
        groupEvidenceBytes += yield* validator.retainGroupSteps(
          node,
          start + index,
        );
      }
    }
    validator.commitRange(next);
    ranges.push(next);
  }

  // A retained ancestor can outlive its block. Validate it as a one-slot
  // answer and bind the evidence to the retained topology, not the block.
  const pending = new Set<string>();
  for (const { id } of request.groups) {
    yield;
    pending.add(id);
  }
  for (const { group, ordinal } of proof.groups) {
    yield;
    const prior = groups.get(group.id);
    check(
      prior &&
        pending.delete(group.id) &&
        ordinal === prior.ordinal &&
        group.childCount === prior.childCount &&
        group.leafCount === prior.leafCount &&
        (group.leafCount === undefined ||
          prior.route.length !== query.rowGroups.length ||
          group.leafCount === group.childCount),
    );
    const route = prior.route.slice(0, -1);
    const siblingCount = route.length
      ? groups.get(remoteGroupId(route))?.childCount
      : session.rootCount;
    check(siblingCount !== undefined);
    const interval = { ...session, route, start: ordinal, end: ordinal + 1 };
    yield* validator.ownedRangeSteps(
      interval,
      { ...interval, siblingCount, entries: [group] },
      false,
    );
    yield* complete(group.aggregates);
    groupEvidenceBytes += yield* validator.retainGroupSteps(group, ordinal);
  }
  check(Number.isSafeInteger(groupEvidenceBytes));
  const scopes = new Set(request.scopes);
  for (const summary of proof.summaries) {
    check(scopes.delete(summary.scope) && summary.completeness === "complete");
    yield* validator.ownedSummarySteps(summary.scope, summary, true);
    yield* complete(summary.values);
  }
  return {
    kind: "verified" as const,
    session: proof.session,
    ranges: Object.freeze(ranges),
    groups: proof.groups,
    summaries: proof.summaries,
    validator,
    ownedBytes,
    // Worst case if every certified block is evicted while its topology remains.
    groupEvidenceBytes,
  };
}

export type VerifiedLiveProof<TRow extends object, TColumns> = Extract<
  ReturnType<typeof validateLiveSteps<TRow, TColumns>> extends Generator<
    void,
    infer T
  >
    ? T
    : never,
  { kind: "verified" }
>;
