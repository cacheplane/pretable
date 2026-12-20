import type {
  PretableRemoteExportAdapter,
  PretableRemoteExportJob as Job,
  PretableRemoteExportRequest as Request,
  PretableRemoteSignal,
  PretableRemoteResult as Result,
} from "@pretable/core";
import type { OrderRow } from "./evaluate";
import type { createOrdersProvider, OrdersExportCapture } from "./provider";

/** Backend only. Partial writes stay private until the job reaches ready.
 * The application owns authenticated delivery. Nothing here returns CSV to the grid. */
export interface OrdersArtifactStore {
  append(jobId: string, chunk: string): void;
  deliver(jobId: string, filename: string): void;
  remove(jobId: string): void;
}

/** Small deterministic test store, shared byte budget across all its jobs. */
export function createMemoryArtifacts(
  deliver: (chunks: readonly string[], filename: string) => void,
  maxBytes = 1024 * 1024,
): OrdersArtifactStore {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1)
    throw RangeError("Invalid byte budget");
  const files = new Map<string, { chunks: string[]; bytes: number }>();
  let used = 0;
  return {
    append(id, chunk) {
      const bytes = Buffer.byteLength(chunk);
      if (bytes > maxBytes - used) throw RangeError("Export storage full");
      const file = files.get(id) ?? { chunks: [], bytes: 0 };
      file.chunks.push(chunk);
      file.bytes += bytes;
      used += bytes;
      files.set(id, file);
    },
    deliver(id, filename) {
      const file = files.get(id);
      if (!file) throw Error("Missing export");
      deliver(Object.freeze([...file.chunks]), filename);
    },
    remove(id) {
      used -= files.get(id)?.bytes ?? 0;
      files.delete(id);
    },
  };
}

// Server-owned registry. Only the customer label may be exported.
export const headers = {
  id: "ID",
  region: "Region",
  customerLabel: "Customer",
  amount: "Amount",
} as const;
type Column = keyof typeof headers;
function supported(input: Request) {
  const { columns, delimiter, bom } = input;
  return (
    Object.keys(input).every((key) =>
      [
        "idempotencyKey",
        "session",
        "registryVersion",
        "columns",
        "delimiter",
        "bom",
      ].includes(key),
    ) &&
    Array.isArray(columns) &&
    columns.length > 0 &&
    columns.length <= Object.keys(headers).length &&
    new Set(columns).size === columns.length &&
    Array.from(columns).every(
      (id) => typeof id === "string" && Object.hasOwn(headers, id),
    ) &&
    (delimiter === undefined || [",", ";", "\t"].includes(delimiter)) &&
    (bom === undefined || typeof bom === "boolean")
  );
}
export function csvField(raw: OrderRow[Column], delimiter: string) {
  let value = String(raw ?? "");
  // Protect untrusted text before RFC quoting. Real negative numbers stay numeric.
  if (typeof raw === "string" && /^[=+\-@\t\r\n]/.test(raw))
    value = "'" + value;
  return value.includes(delimiter) || /["\r\n]/.test(value)
    ? '"' + value.replaceAll('"', '""') + '"'
    : value;
}

type Entry = {
  identity: Pick<Job, "jobId" | "queryKey" | "resultToken" | "createdAt">;
  job: Job;
  signature: string;
  key: string;
  pin: OrdersExportCapture;
  columns: Column[];
  delimiter: string;
  bom: boolean;
  count: number;
  deadline: number;
  timer?: ReturnType<typeof setTimeout>;
};
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (
  code:
    | "expired"
    | "unsupported-query"
    | "invalid-query"
    | "transient"
    | "cancelled",
): Result<never> => ({ ok: false, error: { code } });

/** One service per authorized orders dataset. Production needs shared durable
 * idempotency, worker and artifact storage across processes. */
export function createOrdersExportJobs(
  provider: ReturnType<typeof createOrdersProvider>,
  store: OrdersArtifactStore,
  options: {
    maxJobs?: number;
    batchSize?: number;
    ttlMs?: number;
    now?: () => number;
  } = {},
): PretableRemoteExportAdapter & { dispose(): void } {
  const {
    maxJobs = 16,
    batchSize = 64,
    ttlMs = 60_000,
    now = Date.now,
  } = options;
  if (
    ![maxJobs, batchSize, ttlMs].every(
      (n) => Number.isSafeInteger(n) && n > 0,
    ) ||
    batchSize > 100 ||
    ttlMs > 2147483647
  )
    throw RangeError("Invalid job limits");
  const jobs = new Map<string, Entry>();
  const keys = new Map<string, Entry>();
  const worker = new AbortController();
  const backend = provider.exportBackend;
  function drop(entry: Entry) {
    const { jobId } = entry.identity;
    jobs.delete(jobId);
    keys.delete(entry.key);
    clearTimeout(entry.timer);
    store.remove(jobId);
    void provider.releaseExport(entry.pin);
  }
  function clear() {
    for (const entry of jobs.values()) drop(entry);
  }
  function access<T>(
    signal: PretableRemoteSignal,
    action: () => Result<T>,
  ): Result<T> {
    if (worker.signal.aborted) return fail("cancelled");
    const auth = backend.authorize(signal);
    if (!auth.ok) {
      if (auth.error.code === "unauthorized") clear();
      return auth;
    }
    for (const entry of jobs.values()) if (entry.deadline <= now()) drop(entry);
    return action();
  }
  function finish(entry: Entry, job: Job) {
    clearTimeout(entry.timer);
    entry.job = job;
    if (job.state !== "ready") store.remove(job.jobId);
    void provider.releaseExport(entry.pin);
    entry.timer = setTimeout(
      () => drop(entry),
      Math.max(0, entry.deadline - now()),
    );
  }
  function work(entry: Entry) {
    const { jobId } = entry.identity;
    // Reads and storage callbacks can synchronously cancel or dispose a job.
    const ownsPage = () =>
      jobs.get(jobId) === entry &&
      (entry.job.state === "queued" || entry.job.state === "running");
    if (!ownsPage()) return;
    if (entry.deadline <= now()) {
      drop(entry);
      return;
    }
    const page = backend.readPage(
      entry.pin,
      worker.signal,
      entry.count,
      batchSize,
    );
    if (!ownsPage()) return;
    if (!page.ok) {
      if (page.error.code === "unauthorized") {
        clear();
        return;
      }
      finish(
        entry,
        page.error.code === "expired"
          ? { ...entry.identity, state: "expired" }
          : { ...entry.identity, state: "failed", error: page.error },
      );
      return;
    }
    const { delimiter, columns } = entry;
    function append(chunk: string) {
      store.append(jobId, chunk);
      if (ownsPage()) return true;
      store.remove(jobId);
      return false;
    }
    try {
      if (entry.job.state === "queued") {
        entry.job = { ...entry.identity, state: "running" };
        if (
          !append(
            (entry.bom ? "\uFEFF" : "") +
              columns.map((c) => headers[c]).join(delimiter),
          )
        )
          return;
      }
      for (const row of page.value) {
        if (
          !append(
            "\r\n" +
              columns.map((c) => csvField(row[c], delimiter)).join(delimiter),
          )
        )
          return;
        entry.count++;
      }
    } catch {
      if (!ownsPage()) return;
      finish(entry, {
        ...entry.identity,
        state: "failed",
        error: { code: "transient" },
      });
      return;
    }
    if (page.value.length === batchSize) {
      entry.timer = setTimeout(() => work(entry), 1);
      return;
    }
    finish(entry, {
      ...entry.identity,
      state: "ready",
      recordCount: entry.count,
      filename: "orders.csv",
      format: "csv",
      expiresAt: entry.deadline,
    });
  }
  return {
    async create(request, signal) {
      return access<Job>(signal, () => {
        if (!request || typeof request !== "object")
          return fail("invalid-query");
        const { session, idempotencyKey: key } = request;
        if (
          !session ||
          typeof key !== "string" ||
          !key ||
          key.length > 256 ||
          typeof session.sessionId !== "string" ||
          typeof session.queryKey !== "string" ||
          typeof session.resultToken !== "string" ||
          typeof request.registryVersion !== "string"
        )
          return fail("invalid-query");
        if (!supported(request)) return fail("unsupported-query");
        const { delimiter = ",", bom = false } = request;
        const signature = JSON.stringify([
          session.sessionId,
          session.queryKey,
          session.resultToken,
          request.registryVersion,
          [...request.columns],
          delimiter,
          bom,
        ]);
        const existing = keys.get(key);
        if (existing)
          return signature === existing.signature
            ? ok(structuredClone(existing.job))
            : fail("invalid-query");
        if (jobs.size >= maxJobs) return fail("transient");
        const pin = backend.capture(session, signal, request);
        if (!pin.ok) return pin;
        const identity = {
          jobId: crypto.randomUUID(),
          queryKey: pin.value.queryKey,
          resultToken: pin.value.resultToken,
          createdAt: now(),
        };
        const entry: Entry = {
          identity,
          job: { ...identity, state: "queued" },
          signature,
          key,
          pin: pin.value,
          delimiter,
          bom,
          columns: [...request.columns] as Column[],
          count: 0,
          deadline: identity.createdAt + ttlMs,
        };
        jobs.set(identity.jobId, entry);
        keys.set(key, entry);
        entry.timer = setTimeout(() => work(entry), 1);
        return ok(structuredClone(entry.job));
      });
    },
    async status(id, signal) {
      return access<Job>(signal, () => {
        const entry = jobs.get(id);
        return entry ? ok(structuredClone(entry.job)) : fail("expired");
      });
    },
    async cancel(id, signal) {
      return access<Job>(signal, () => {
        const entry = jobs.get(id);
        if (!entry) return fail("expired");
        if (entry.job.state === "queued" || entry.job.state === "running")
          finish(entry, { ...entry.identity, state: "cancelled" });
        return ok(structuredClone(entry.job));
      });
    },
    async download(id, signal) {
      return access<void>(signal, () => {
        const entry = jobs.get(id);
        if (!entry || entry.job.state === "expired") return fail("expired");
        if (entry.job.state !== "ready") return fail("invalid-query");
        try {
          store.deliver(id, entry.job.filename);
          return ok(undefined);
        } catch {
          return fail("transient");
        }
      });
    },
    dispose() {
      worker.abort();
      clear();
    },
  };
}
