import type {
  PretableRemoteExportOptions,
  PretableRemoteExportSnapshot,
  PretableRemoteModel,
  PretableRemoteModelSnapshot,
} from "@pretable/core";
import {
  createElement,
  useEffect,
  useId,
  useState,
  useSyncExternalStore,
} from "react";

const idle: PretableRemoteExportSnapshot = { state: "idle" };
const readIdle = () => idle;
const noSubscription = () => () => {};

export function RemoteExport<Row extends object, Columns>({
  model,
  snapshot,
  options,
  announce,
}: {
  model: PretableRemoteModel<Row, Columns>;
  snapshot: PretableRemoteModelSnapshot<Row>;
  options: Omit<PretableRemoteExportOptions, "idempotencyKey">;
  announce?: (message: string) => void;
}) {
  const controller = model.exportJob;
  const read = controller?.getSnapshot ?? readIdle;
  const tracked = useSyncExternalStore(
    controller?.subscribe ?? noSubscription,
    read,
    read,
  );
  const { state, job, request, error } = tracked;
  const description = useId();
  const { status } = snapshot;
  const session = request?.session;
  const current =
    status.state === "ready" &&
    status.session.sessionId === session?.sessionId &&
    status.session.queryKey === session.queryKey &&
    status.session.resultToken === session.resultToken;
  const pending =
    state === "starting" || job?.state === "queued" || job?.state === "running";
  const retry = error?.code === "transient" || error?.code === "timeout";
  const failure = error ?? (job?.state === "failed" ? job.error : undefined);
  const needsRefresh = failure?.code === "expired" && current;
  const [startFailure, setStartFailure] = useState<{
    generation: number;
    tracked: PretableRemoteExportSnapshot;
  }>();
  const startFailed =
    startFailure?.tracked === tracked &&
    startFailure.generation === snapshot.generation;
  if (startFailure && !startFailed) setStartFailure(undefined);
  const retryCancel = tracked.retryAction === "cancel";
  const retryDownload = tracked.retryAction === "download";
  let message = "";
  if (needsRefresh) message = "Export result expired. Refresh required.";
  else if (failure?.code === "expired") message = "Export result expired.";
  else if (retryCancel) message = "Cancellation interrupted. Retry available.";
  else if (retryDownload) message = "Download interrupted. Retry available.";
  else if (retry) message = "Export request interrupted. Retry available.";
  else if (
    failure?.code === "unsupported-query" ||
    failure?.code === "invalid-query"
  )
    message = "Unsupported export settings. Check the columns and CSV options.";
  else if (failure?.code === "unauthorized") message = "Export access denied.";
  else if (failure) message = "Export failed.";
  else if (job) message = `Export ${job.state}.`;
  else if (state === "starting") message = "Starting export.";

  async function start() {
    // An idle, application-owned model may have reached its deadline since render.
    try {
      setStartFailure(undefined);
      const input = { ...options, idempotencyKey: crypto.randomUUID() };
      model.checkExpiry();
      if (
        status.state !== "ready" ||
        model.getSnapshot() !== snapshot ||
        controller?.getSnapshot() !== tracked
      )
        return;
      await controller.start(input);
    } catch {
      if (
        model.getSnapshot() === snapshot &&
        controller?.getSnapshot() === tracked
      )
        setStartFailure({ generation: snapshot.generation, tracked });
    }
  }

  async function cancel() {
    if (controller?.getSnapshot() !== tracked) return;
    if (retryCancel) await controller.retry();
    else await controller.cancel();
  }

  if (startFailed) message = `Could not start export. ${message}`.trim();
  useEffect(() => {
    announce?.(message);
  }, [announce, message]);

  return (
    <div
      role="group"
      aria-label="Server CSV export"
      style={{
        display: "flex",
        gap: 8,
        alignItems: "center",
        flexWrap: "wrap",
      }}
    >
      <button
        type="button"
        disabled={
          !controller ||
          status.state !== "ready" ||
          pending ||
          (retry && !job && current) ||
          needsRefresh
        }
        data-pretable-remote-version-action=""
        onClick={start}
      >
        Export all matching rows
      </button>
      <span id={description}>
        {message}
        {request && (current ? " Current view." : " Previous view.")}
        {job && ` Created ${new Date(job.createdAt).toLocaleString()}.`}
        {job?.state === "ready" &&
          ` ${job.filename} · ${job.recordCount} ${job.recordCount === 1 ? "row" : "rows"} · Expires ${new Date(job.expiresAt).toLocaleString()}.`}
      </span>
      {pending && !error && <progress aria-label="Export progress" />}
      {pending && (
        <button type="button" aria-describedby={description} onClick={cancel}>
          {retryCancel ? "Retry cancellation" : "Cancel export"}
        </button>
      )}
      {retry && !retryCancel && (
        <button
          type="button"
          aria-describedby={description}
          onClick={() => void controller?.retry()}
        >
          {retryDownload ? "Retry download" : "Retry export"}
        </button>
      )}
      {job?.state === "ready" && !retry && (
        <button
          type="button"
          aria-describedby={description}
          onClick={() => void controller?.download()}
        >
          Download CSV
        </button>
      )}
    </div>
  );
}
