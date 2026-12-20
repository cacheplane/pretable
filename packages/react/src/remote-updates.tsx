import type {
  PretableRemoteError,
  PretableRemoteNotificationStatus,
  PretableRemoteStatus,
} from "@pretable/core";
import {
  createElement,
  useState,
  useSyncExternalStore,
  type ReactElement,
} from "react";

import { PretableButton } from "./components/button";

/** Props for {@link PretableRemoteUpdates}. @public */
export interface PretableRemoteUpdatesProps {
  /** Additional grid feedback for the same live region. */
  readonly announcement?: string;
  /** The application owns the model, including query changes and disposal. */
  readonly model: {
    subscribe(listener: () => void): () => void;
    getNotificationStatus(): PretableRemoteNotificationStatus;
    getSnapshot(): {
      readonly generation: number;
      readonly refreshState?: "pending" | "available" | "unavailable";
      readonly status: PretableRemoteStatus;
      readonly error?: PretableRemoteError;
    };
    refresh(): Promise<void>;
  };
}

const labels = {
  off: "",
  checking: "Checking for updates",
  watching: "Watching for updates",
  reconnecting: "Checking for updates",
  "updates-available": "Updates available",
  "updates-reconnecting": "Updates available",
  "refresh-required": "Refresh required",
  loading: "Loading…",
  refreshing: "Refreshing… · Stale data",
  failed: "Refresh failed · Refresh required",
  stale: "Refresh failed · Stale data · Refresh required",
  expired: "Data expired · Refresh required",
  denied: "Access denied",
  unavailable: "Unable to load this view",
};

function readState(
  model: PretableRemoteUpdatesProps["model"],
  requestedGeneration?: number,
) {
  const { status, error, refreshState, generation } = model.getSnapshot();
  if (status.state === "error" && status.error.code === "unauthorized")
    return "denied";
  if (
    refreshState === "unavailable" &&
    status.state !== "idle" &&
    status.state !== "disposed"
  )
    return "unavailable";
  switch (status.state) {
    case "idle":
    case "disposed":
      return null;
    case "loading":
      return refreshState === "available" ? "failed" : "loading";
    case "ready": {
      const feed = model.getNotificationStatus();
      // A later notice takes over the live region, even in this generation.
      if (generation === requestedGeneration) {
        if (feed === "checking") return "refreshed";
        if (feed === "off") return "refreshed-off";
      }
      return feed;
    }
    case "error":
      return status.error.code === "expired" ? "expired" : "failed";
    case "stale":
      if (error?.code === "expired") return "expired";
      return error || refreshState === "available" ? "stale" : "refreshing";
  }
}

/**
 * Place in the application toolbar outside the scrolling remote viewport.
 * Observes an existing model without starting a watch or requesting rows.
 *
 * @public
 */
export function PretableRemoteUpdates({
  model,
  announcement,
}: PretableRemoteUpdatesProps): ReactElement | null {
  const [request, setRequest] = useState<{
    model: PretableRemoteUpdatesProps["model"];
    generation: number;
  }>();
  if (request && request.model !== model) setRequest(undefined);

  const read = () =>
    readState(model, request?.model === model ? request.generation : undefined);
  const state = useSyncExternalStore(model.subscribe, read, read);
  if (!state) return null;

  const busy = state === "refreshing" || state === "loading";
  const reconnecting =
    state === "reconnecting" || state === "updates-reconnecting";
  const refreshed = state === "refreshed" || state === "refreshed-off";
  const label =
    state === "refreshed"
      ? labels.checking
      : state === "refreshed-off"
        ? labels.off
        : labels[state];

  return (
    <span
      data-pretable-remote-updates=""
      style={{ display: "inline-flex", alignItems: "center", gap: "0.5em" }}
    >
      <span
        style={{
          display: "inline-grid",
          inlineSize: "24ch",
          minBlockSize: "2lh",
          alignContent: "center",
        }}
      >
        <span role="status" aria-live="polite" aria-atomic="false">
          {refreshed && <span className="pt-sr-only">Refreshed. </span>}
          {label}
          {announcement && <span> {announcement}</span>}
        </span>
        {reconnecting && <small>Reconnecting</small>}
      </span>
      {state !== "denied" && state !== "unavailable" && (
        <PretableButton
          site="remote-refresh"
          aria-disabled={busy}
          onClick={() => {
            if (busy) return;
            void model.refresh();
            setRequest({ model, generation: model.getSnapshot().generation });
          }}
        >
          Refresh
        </PretableButton>
      )}
    </span>
  );
}
