import {
  createRemoteModel,
  remoteAggregateDefinitionKey,
  type PretableRemoteNotice,
  type PretableRemoteProvider,
  type PretableRemoteRangeRequest,
  type PretableRemoteResult,
  type PretableRemoteSession,
  type PretableRemoteSummary,
} from "@pretable/core";
import { act } from "@testing-library/react";
import { onTestFinished, vi } from "vitest";
import { fixture, remoteColumns, type RemoteRow } from "./remote-fixture";

function range(request: PretableRemoteRangeRequest) {
  return {
    ...request,
    siblingCount: request.rootCount,
    entries: Array.from(
      { length: Math.min(request.end, request.rootCount) - request.start },
      (_, i) => {
        const id = i + request.start;
        const amount =
          id === 1 ? (request.resultToken === "A" ? 20 : 25) : 10 + id;
        return { kind: "leaf" as const, id, row: { amount } };
      },
    ),
  };
}
function summary(
  session: PretableRemoteSession,
  scope: PretableRemoteSummary["scope"],
): PretableRemoteSummary {
  const a = session.resultToken === "A";
  return {
    ...session,
    scope,
    registryVersion: "1",
    aggregateIds: ["sum"],
    authority: "server",
    completeness: "complete",
    values: {
      sum: {
        aggregateDefinitionKey: remoteAggregateDefinitionKey(
          "1",
          "amount",
          "sum",
        ),
        authority: "server",
        state: "ready",
        completeness: "complete",
        value:
          scope === "all"
            ? a
              ? 115
              : session.resultToken === "B"
                ? 120
                : 125
            : a
              ? 75
              : 80,
      },
    },
  };
}

type Message = PretableRemoteResult<PretableRemoteNotice>;
type Provider = PretableRemoteProvider<RemoteRow, typeof remoteColumns>;
export const tick = (ms = 10) => act(() => vi.advanceTimersByTimeAsync(ms));
export function liveFixture(rootCount = 2, blockSize = 10) {
  const base = fixture(false, rootCount, blockSize, true);
  base.model.dispose();
  const { query } = base;
  let send!: (result: Message | undefined) => void;
  let sequence = 0;
  const session = (queryKey: string, cursor = "A") => ({
    queryKey,
    rootCount,
    resultToken: cursor,
    sessionId: "private-" + ++sequence,
    changes: { streamId: "private-feed", cursor },
  });
  const open = vi.fn(async (_: unknown, queryKey: string) => ({
    ok: true as const,
    value: session(queryKey),
  }));
  const release = vi.fn(async () => {});
  const pull = vi.fn<NonNullable<Provider["liveValues"]>["pull"]>(
    async ({ base, target, ranges, scopes }) => {
      const next = session(base.queryKey, target.cursor);
      return {
        ok: true,
        value: {
          kind: "verified",
          stable: true,
          base,
          session: next,
          groups: [],
          ranges: ranges.map((interval) =>
            base.resultToken === "B"
              ? { kind: "unchanged", ...interval }
              : { kind: "replace", range: range({ ...next, ...interval }) },
          ),
          summaries: scopes.map((scope) => summary(next, scope)),
        },
      };
    },
  );
  const read = vi.fn<Provider["read"]>(async (request) => ({
    ok: true,
    value: range(request),
  }));
  const started = vi.fn<() => void>();
  const provider: Provider = {
    ...base.provider,
    read,
    release,
    capabilities: {
      ...base.provider.capabilities,
      summaries: { all: "same-version", filtered: "same-version" },
    },
    summary: async (session, scope) => ({
      ok: true,
      value: summary(session, scope),
    }),
    notifications: {
      open,
      async *watch({ signal }) {
        started();
        signal.addEventListener("abort", () => send(undefined), { once: true });
        while (!signal.aborted) {
          const next = await new Promise<Message | undefined>((resolve) => {
            send = resolve;
          });
          if (!next) return;
          yield next;
        }
      },
    },
    liveValues: { pull },
  };
  const model = createRemoteModel(provider, {
    liveValues: true,
    notifications: true,
    blockSize,
  });
  onTestFinished(() => model.dispose());
  async function deliver(result: Message) {
    await act(async () => {
      send(result);
      await vi.advanceTimersByTimeAsync(10);
    });
  }
  const checkpoint = (cursor = "A") =>
    deliver({ ok: true, value: { kind: "caught-up", cursor } });
  const change = (previous = "A", cursor = "B") =>
    deliver({ ok: true, value: { kind: "changed", previous, cursor } });
  async function start() {
    const opening = model.setQuery(query);
    await tick();
    await opening;
    await checkpoint();
  }
  return {
    model,
    query,
    provider,
    open,
    started,
    release,
    read,
    pull,
    deliver,
    checkpoint,
    change,
    start,
  };
}
