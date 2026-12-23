import type {
  PretableRemoteError,
  PretableRemoteLiveController,
  PretableRemoteNotificationStatus,
  PretableRemoteStatus,
} from "@pretable/core";
import {
  createElement,
  useLayoutEffect,
  useMemo,
  useRef,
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
    readonly liveValues?: PretableRemoteLiveController;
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
  live: "Live",
  updating: "Updating",
  paused: "Paused",
  structural: "Order or grouping changed · Refresh required",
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
      const live = model.liveValues?.getSnapshot();
      if (live?.available) {
        if (live.recovery === "structural") return "structural";
        if (live.recovery || feed === "refresh-required")
          return "refresh-required";
        if (live.paused) return "paused";
        if (live.pending) return "updating";
        if (feed === "watching") return "live";
      }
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

// During sustained pulls the visible label follows every checkpoint, but
// keep one polite announcement until the feed has been quiet for longer
// than a pull interval. Recovery and reader actions always interrupt it.
function toolbarStore(
  model: PretableRemoteUpdatesProps["model"],
  generation?: number,
  onNotification?: () => void,
) {
  let burst = false;
  let last:
    | {
        state: ReturnType<typeof readState>;
        reconnecting: boolean;
        updates: boolean;
        burst: boolean;
      }
    | undefined;
  function read() {
    const state = readState(model, generation);
    const feed = model.getNotificationStatus();
    const reconnecting =
      feed === "reconnecting" || feed === "updates-reconnecting";
    const updates = !!model.liveValues?.getSnapshot().pending;
    if (
      last &&
      last.state === state &&
      last.reconnecting === reconnecting &&
      last.updates === updates &&
      last.burst === burst
    )
      return last;
    return (last = { state, reconnecting, updates, burst });
  }
  function subscribe(listener: () => void) {
    let quiet: ReturnType<typeof setTimeout> | undefined;
    function stop() {
      clearTimeout(quiet);
      quiet = undefined;
      burst = false;
    }
    function update() {
      const { state, reconnecting } = read();
      if (reconnecting) stop();
      else if (state === "updating") {
        stop();
        burst = true;
      } else if (state === "checking" || state === "live") {
        if (burst && quiet === undefined)
          quiet = setTimeout(() => {
            stop();
            listener();
          }, 1500);
      } else stop();
      listener();
    }
    const unsubscribe = model.subscribe(() => {
      onNotification?.();
      update();
    });
    update();
    return () => {
      unsubscribe();
      stop();
    };
  }
  return { read, subscribe };
}

function follows(state: ReturnType<typeof readState>) {
  return (
    state === "live" ||
    state === "paused" ||
    state === "updating" ||
    state === "checking" ||
    state === "refreshed" ||
    state === "reconnecting"
  );
}

// Observe the retiring element while it is still connected. A later effect
// cannot distinguish a removed focused control from focus outside this grid.
function useRecoveryFocus(model: PretableRemoteUpdatesProps["model"]) {
  const status = useRef<HTMLSpanElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const refresh = useRef<HTMLButtonElement>(null);
  useLayoutEffect(
    () =>
      model.subscribe(() => {
        const safe = status.current;
        if (!safe) return;
        const state = readState(model);
        const active = safe.ownerDocument.activeElement;
        if (state === "denied" || state === "unavailable") {
          const content =
            safe.closest("[data-pretable-remote]") ??
            safe.closest("[data-pretable-remote-updates]");
          if (content?.contains(active) && active !== safe)
            safe.focus({ preventScroll: true });
        } else if (active && active === toggle.current && !follows(state)) {
          refresh.current?.focus({ preventScroll: true });
        }
      }),
    [model],
  );
  return { status, toggle, refresh };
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
  return <RemoteUpdates model={model} feedback={[announcement]} />;
}

// Keep each feedback source on its own stable node in the same polite region.
// Updating a copy or export result must not repeat an earlier range reset.
export function RemoteUpdates({
  model,
  feedback,
  onNotification,
}: {
  model: PretableRemoteUpdatesProps["model"];
  feedback: readonly (string | undefined)[];
  onNotification?: () => void;
}): ReactElement | null {
  const [request, setRequest] = useState<{
    model: PretableRemoteUpdatesProps["model"];
    generation: number;
  }>();
  if (request && request.model !== model) setRequest(undefined);

  const generation = request?.model === model ? request.generation : undefined;
  const { read, subscribe } = useMemo(
    () => toolbarStore(model, generation, onNotification),
    [model, generation, onNotification],
  );
  const { state, reconnecting, updates, burst } = useSyncExternalStore(
    subscribe,
    read,
    read,
  );
  const { status, toggle, refresh } = useRecoveryFocus(model);
  const live = model.liveValues;
  if (!state) return null;

  const busy = state === "refreshing" || state === "loading";
  const available = live?.getSnapshot().available;
  const paused = state === "paused";
  const protectedView = state !== "denied" && state !== "unavailable";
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
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "0.5em",
        flexWrap: "wrap",
      }}
    >
      <span
        style={{
          display: "inline-grid",
          inlineSize: "24ch",
          maxInlineSize: "100%",
          overflowWrap: "anywhere",
          minBlockSize: "2lh",
          alignContent: "center",
        }}
      >
        {burst && <span aria-live="off">{label}</span>}
        <span
          ref={status}
          tabIndex={-1}
          role="status"
          aria-live="polite"
          aria-atomic="false"
        >
          {refreshed && <span className="pt-sr-only">Refreshed. </span>}
          {burst ? (
            <span className="pt-sr-only">Updating values. </span>
          ) : (
            <span>{label}</span>
          )}
          {protectedView && live && !available && (
            <span> Live updates unavailable</span>
          )}
          {paused && updates && <span> · Updates available</span>}
          {available && follows(state) && reconnecting && (
            <span> Reconnecting</span>
          )}
          {protectedView &&
            feedback.map((message, index) =>
              message ? <span key={index}> {message}</span> : null,
            )}
        </span>
        {!available && reconnecting && <small>Reconnecting</small>}
      </span>
      {live && available && follows(state) && (
        <PretableButton
          ref={toggle}
          site="remote-live"
          style={{ minInlineSize: "9ch" }}
          onClick={() => {
            if (!follows(readState(model))) return;
            if (paused) live.resume();
            else live.pause();
          }}
        >
          {paused ? "Resume" : "Pause"}
        </PretableButton>
      )}
      {protectedView && (
        <PretableButton
          ref={refresh}
          site="remote-refresh"
          aria-disabled={busy}
          onClick={() => {
            const current = model.getSnapshot().refreshState;
            if (busy || current === "pending" || current === "unavailable")
              return;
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
