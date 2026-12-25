import type {
  PretableRemoteNotice,
  PretableRemoteProvider,
  PretableRemoteSignal,
  PretableRemoteWatchedSession,
} from "@pretable/core";
import { post } from "../remote-grouped/provider";
import { capabilities, type Fields, type Station } from "./contract";

const url = "/api/docs/remote-live";
type Provider = PretableRemoteProvider<Station, Fields>;
const open: NonNullable<Provider["notifications"]>["open"] = (
  query,
  queryKey,
  signal,
) =>
  post<PretableRemoteWatchedSession>(
    url,
    { action: "open", query, queryKey },
    signal,
  );

function wait(signal: PretableRemoteSignal, ms: number) {
  return new Promise<void>((resolve) => {
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    }
    const timer = setTimeout(finish, ms);
    signal.addEventListener("abort", finish, { once: true });
    if (signal.aborted) finish();
  });
}

export const provider: Provider = {
  capabilities,
  open,
  notifications: {
    open,
    async *watch({ after, signal }) {
      let cursor = after.cursor;
      while (!signal.aborted) {
        // Only request linked positions. Pretable decides when to pull values.
        const result = await post<{
          notices: PretableRemoteNotice[];
          delay: number;
        }>(url, { action: "watch", after: cursor }, signal);
        if (!result.ok) {
          yield result;
          return;
        }
        const batch = result.value;
        if (
          !Array.isArray(batch?.notices) ||
          !batch.notices.length ||
          batch.notices.length > 61 ||
          !Number.isFinite(batch.delay)
        ) {
          yield { ok: false, error: { code: "invalid-response" } };
          return;
        }
        // The model checks each notice and its link before asking for the next.
        for (const value of batch.notices) {
          if (signal.aborted) return;
          yield { ok: true, value };
          if (value.kind === "gap") return;
          cursor = value.cursor;
        }
        // Keep real checkpoints under 15 seconds apart in a background tab.
        await wait(
          signal,
          document.hidden ? 12000 : Math.max(500, Math.min(6000, batch.delay)),
        );
      }
    },
  },
  liveValues: {
    pull: (request, signal) => post(url, { action: "pull", request }, signal),
  },
  read: (request, signal) => post(url, { action: "read", request }, signal),
  summary: (session, scope, signal) =>
    post(url, { action: "summary", session, scope }, signal),
  release: async () => {}, // The demo holds no server resources.
};
