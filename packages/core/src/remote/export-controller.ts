import type {
  PretableRemoteError as RemoteError,
  PretableRemoteExportAdapter as Adapter,
  PretableRemoteExportController,
  PretableRemoteExportJob as Job,
  PretableRemoteExportOptions as Options,
  PretableRemoteExportRequest as Request,
  PretableRemoteExportSnapshot as Snapshot,
  PretableRemoteResult,
  PretableRemoteSession,
} from "./types";
import {
  snapshotWire,
  validateRemoteResult,
  validRemoteError,
} from "./validate-response";

// Limits are UTF-16 code units. The single retained job can outlive its view.
const text = (value: unknown) =>
  typeof value === "string" && value.length > 0 && value.length <= 256;
function captureSession(session?: PretableRemoteSession) {
  if (!session) return;
  const { queryKey, sessionId, resultToken, rootCount, expiresAt } = session;
  if (
    queryKey.length > 65536 ||
    sessionId.length > 4096 ||
    resultToken.length > 4096
  )
    return;
  return Object.freeze({
    queryKey,
    sessionId,
    resultToken,
    rootCount,
    ...(expiresAt === undefined ? {} : { expiresAt }),
  });
}
const pending = (job?: Job) =>
  job?.state === "queued" || job?.state === "running";
const retryDelays = [250, 1000];
const maxPolls = 300;
type Action = keyof Adapter;

function readOptions(input: Options) {
  try {
    const options = snapshotWire(input);
    if (
      Object.keys(options).every((key) =>
        [
          "idempotencyKey",
          "registryVersion",
          "columns",
          "delimiter",
          "bom",
        ].includes(key),
      ) &&
      text(options.idempotencyKey) &&
      text(options.registryVersion) &&
      Array.isArray(options.columns) &&
      options.columns.length > 0 &&
      options.columns.length <= 1024 &&
      options.columns.every(text) &&
      new Set(options.columns).size === options.columns.length &&
      (options.delimiter === undefined ||
        [",", ";", "\t"].includes(options.delimiter)) &&
      (options.bom === undefined || typeof options.bom === "boolean")
    )
      return options;
  } catch {
    /* Unsupported wire value. */
  }
}

function sameOptions(a: Options, b: Options) {
  return (
    a.registryVersion === b.registryVersion &&
    a.delimiter === b.delimiter &&
    a.bom === b.bom &&
    a.columns.length === b.columns.length &&
    a.columns.every((id, i) => id === b.columns[i])
  );
}

function diagnostic(error: RemoteError): RemoteError {
  if (error.code === "unauthorized")
    return Object.freeze({ code: error.code, scope: error.scope });
  if (error.code === "transient" && error.retryAfterMs !== undefined)
    return Object.freeze({
      code: error.code,
      retryAfterMs: error.retryAfterMs,
    });
  return Object.freeze({ code: error.code });
}

// Never retain extensions such as artifact bytes, credentials or provider diagnostics.
function readJob(raw: Job, { session }: Request, previous?: Job) {
  try {
    const fields = ["jobId", "queryKey", "resultToken", "createdAt", "state"];
    const state = Object.getOwnPropertyDescriptor(raw, "state")?.value;
    if (state === "ready")
      fields.push("recordCount", "expiresAt", "filename", "format");
    if (state === "failed") fields.push("error");
    if (Object.keys(raw).some((key) => !fields.includes(key))) return;
    const job = snapshotWire(raw);
    if (
      !text(job.jobId) ||
      !Number.isFinite(job.createdAt) ||
      job.queryKey !== session.queryKey ||
      job.resultToken !== session.resultToken ||
      (previous &&
        (job.jobId !== previous.jobId || job.createdAt !== previous.createdAt))
    )
      return;
    switch (job.state) {
      case "queued":
      case "running":
      case "cancelled":
      case "expired":
        return job;
      case "failed":
        return validRemoteError(job.error)
          ? Object.freeze({ ...job, error: diagnostic(job.error) })
          : undefined;
      case "ready":
        return job.format === "csv" &&
          text(job.filename) &&
          Number.isSafeInteger(job.recordCount) &&
          job.recordCount >= 0 &&
          Number.isFinite(job.expiresAt)
          ? job
          : undefined;
    }
  } catch {
    /* Reject non-wire payloads without invoking accessors. */
  }
}

function validateAnswer(
  raw: unknown,
  action: Action,
  request: Request,
  job?: Job,
): PretableRemoteResult<Job | undefined> {
  const answer = validateRemoteResult<Job>(raw);
  if (!answer.ok) return { ok: false, error: diagnostic(answer.error) };
  if (action === "download") {
    if (answer.value === undefined) return { ok: true, value: undefined };
  } else {
    const next = readJob(answer.value, request, job);
    if (next?.state === "failed" && next.error.code === "unauthorized")
      return { ok: false, error: next.error };
    if (next) return { ok: true, value: next };
  }
  return { ok: false, error: { code: "invalid-response" } };
}

export function createExportController(
  adapter: Adapter,
  current: () => PretableRemoteSession | undefined,
  now: () => number,
  revoke?: (session: PretableRemoteSession) => void,
) {
  const listeners = new Set<() => void>();
  let snapshot: Snapshot = Object.freeze({ state: "idle" });
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inflight:
    { action: Action; owner: AbortController; done: Promise<void> } | undefined;
  let polls = 0;
  // Reserve before calling the adapter, including synchronous reentry. Abort
  // settles the command but only physical settlement frees transport capacity.
  const occupied = new Set<Action>();
  let cancelling = false;
  let retryAction: Action | undefined;

  function publish(next: Snapshot, staged?: () => void) {
    snapshot = Object.freeze(next);
    staged?.();
    for (const listener of [...listeners]) {
      if (snapshot !== next) break;
      if (!listeners.has(listener)) continue;
      try {
        listener();
      } catch {
        /* Observers cannot interrupt tracking. */
      }
    }
  }
  function replace(next: Snapshot, staged?: () => void) {
    clearTimeout(timer);
    const previous = inflight;
    inflight = undefined;
    cancelling = false;
    polls = 0;
    retryAction = undefined;
    publish(next, staged);
    previous?.owner.abort();
  }
  function expire({ jobId, queryKey, resultToken, createdAt }: Job) {
    replace({
      state: "tracking",
      request: snapshot.request,
      job: Object.freeze({
        jobId,
        queryKey,
        resultToken,
        createdAt,
        state: "expired",
      }),
    });
  }
  function watchExpiry(job: Job & { state: "ready" }) {
    const remaining = job.expiresAt - now();
    if (snapshot.job !== job) return;
    if (remaining <= 0) expire(job);
    else
      timer = setTimeout(
        () => watchExpiry(job),
        Math.min(remaining, 2_147_483_647),
      );
  }

  function timeout(action: Action) {
    retryAction = action;
    publish({
      ...snapshot,
      retryAction: action,
      state: "error",
      error: Object.freeze({ code: "timeout" }),
    });
  }

  function schedulePoll(job: Job) {
    if (snapshot.job !== job || inflight) return;
    if (polls >= maxPolls) return timeout("status");
    timer = setTimeout(() => {
      polls++;
      void run("status");
    }, 1000);
  }

  function run(
    action: Action,
    attempt = 0,
    deadline = now() + 30_000,
  ): Promise<void> {
    const { request, job } = snapshot;
    if (!request || disposed) return Promise.resolve();
    if (inflight?.action === action) return inflight.done;
    const remaining = deadline - now();
    if (remaining <= 0 || occupied.has(action)) {
      // Cancellation can acknowledge a running job before its prior poll settles.
      if (action === "status" && remaining > 0) {
        timer = setTimeout(
          () => void run(action, attempt, deadline),
          Math.min(1000, remaining),
        );
      } else if (!inflight && retryAction !== action) timeout(action);
      return Promise.resolve();
    }
    const previous = inflight;
    let finish!: () => void;
    const task = {
      action,
      owner: new AbortController(),
      done: new Promise<void>((resolve) => {
        finish = resolve;
      }),
    };
    inflight = task;
    retryAction = undefined;
    if (action !== "download") clearTimeout(timer);
    const signal = task.owner.signal;
    function overdue() {
      if (inflight !== task) return;
      inflight = undefined;
      timeout(action);
      task.owner.abort();
    }
    const alarm = setTimeout(overdue, remaining);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(alarm);
        finish();
      },
      { once: true },
    );
    previous?.owner.abort();
    async function perform(request: Request) {
      if (signal.aborted) return;
      occupied.add(action);
      let raw: unknown;
      try {
        raw = await (action === "create"
          ? adapter.create(request, signal)
          : adapter[action](job!.jobId, signal));
      } catch {
        raw = { ok: false, error: { code: "transient" } };
      }
      occupied.delete(action);
      clearTimeout(alarm);
      const answer = validateAnswer(raw, action, request, job);
      // Late revocation still applies to the originating session. Only the
      // model can determine whether a newer job shares that authorization.
      if (!answer.ok && answer.error.code === "unauthorized") {
        const { scope } = answer.error;
        const notify = () => {
          try {
            if (scope === "session") revoke?.(request.session);
          } catch {
            /* Composition observers cannot interrupt revocation cleanup. */
          }
        };
        if (snapshot.request === request)
          replace({ state: "error", error: answer.error }, notify);
        else notify();
        return;
      }
      if (inflight !== task) return;
      if (now() >= deadline) return overdue();
      inflight = undefined;
      if (!answer.ok) {
        const { error } = answer;
        if (error.code === "expired" && job) return expire(job);
        if (
          error.code === "transient" &&
          (action === "create" || action === "status") &&
          attempt < retryDelays.length
        ) {
          timer = setTimeout(
            () => void run(action, attempt + 1, deadline),
            Math.min(
              deadline - now(),
              Math.max(retryDelays[attempt]!, error.retryAfterMs ?? 0),
            ),
          );
          return;
        }
        if (error.code === "transient" || error.code === "timeout")
          retryAction = action;
        publish({
          state: "error",
          ...(retryAction ? { retryAction } : {}),
          request,
          job,
          error: Object.freeze(error),
        });
        return;
      }
      const next = answer.value;
      if (!next) {
        if (snapshot.error) publish({ state: "tracking", request, job });
        return;
      }
      if (next.state === "ready" && next.expiresAt <= now())
        return expire(next);
      publish({ state: "tracking", request, job: next });
      if (snapshot.job !== next) return;
      if (next.state === "ready") return watchExpiry(next);
      if (!pending(next) || inflight) return;
      if (cancelling && action === "create") return run("cancel");
      schedulePoll(next);
    }
    void perform(request).then(finish);
    return task.done;
  }
  const handle: PretableRemoteExportController = {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      if (!disposed) {
        if (!listeners.has(listener) && listeners.size >= 256)
          throw new RangeError("Remote subscription capacity");
        listeners.add(listener);
      }
      return () => {
        listeners.delete(listener);
      };
    },
    async start(input) {
      if (disposed) return;
      const options = readOptions(input);
      const session = captureSession(current());
      const { request, job } = snapshot;
      const sameSession =
        request &&
        session &&
        request.session.sessionId === session.sessionId &&
        request.session.queryKey === session.queryKey &&
        request.session.resultToken === session.resultToken;
      if (
        request &&
        options &&
        request.idempotencyKey === options.idempotencyKey
      ) {
        if (!sameSession || !sameOptions(request, options))
          throw Error("export key already in use");
        return inflight?.done;
      }
      if (snapshot.state === "starting" || pending(job))
        throw Error("export already active");
      if (
        sameSession &&
        (snapshot.error?.code === "expired" ||
          (job?.state === "failed" && job.error.code === "expired"))
      )
        return;
      if (
        !session ||
        !options ||
        (session.expiresAt !== undefined && session.expiresAt <= now())
      ) {
        const error: RemoteError = {
          code: session && options ? "expired" : "invalid-query",
        };
        replace({ state: "error", error: Object.freeze(error) });
        return;
      }
      const captured = Object.freeze({
        ...options,
        session,
      });
      replace({ state: "starting", request: captured });
      if (snapshot.request === captured) return run("create");
    },
    async cancel() {
      if (snapshot.state === "starting") {
        cancelling = true;
        return inflight?.done;
      }
      if (pending(snapshot.job)) return run("cancel");
    },
    async download() {
      const { job } = snapshot;
      if (job?.state !== "ready") return;
      if (job.expiresAt <= now()) return expire(job);
      return run("download");
    },
    async retry() {
      if (!retryAction || inflight || occupied.has(retryAction)) return;
      polls = 0;
      const action = retryAction;
      const { request } = snapshot;
      retryAction = undefined;
      if (action === "download") return handle.download();
      if (action === "create") publish({ state: "starting", request });
      if (request === snapshot.request) return run(action);
    },
  };
  function clear(staged?: () => void) {
    if (snapshot.state === "idle") staged?.();
    else replace({ state: "idle" }, staged);
  }
  return {
    handle,
    clear,
    dispose() {
      disposed = true;
      listeners.clear();
      clear();
    },
  };
}
