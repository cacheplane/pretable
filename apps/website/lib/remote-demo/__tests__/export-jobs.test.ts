import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  createRemoteModel,
  prepareRemoteQuery,
  type PretableRemoteResult,
  type PretableRemoteExportRequest,
} from "@pretable/core";
import {
  createOrdersProvider,
  ordersQuery,
  type OrdersQuery,
} from "../provider";
import { createOrdersDataset, demoOrders } from "../dataset";
import { createOrdersExportJobs, createMemoryArtifacts } from "../export-jobs";

const signal = () => new AbortController().signal;
function value<T>(result: PretableRemoteResult<T>): T {
  if (!result.ok) throw Error(result.error.code);
  return result.value;
}
beforeEach(() => {
  vi.useFakeTimers({ now: 1000 });
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});
async function fixture(query: OrdersQuery = ordersQuery, initial = demoOrders) {
  const dataset = createOrdersDataset(initial);
  const provider = createOrdersProvider(dataset, {
    consistency: "revision-fence",
  });
  const prepared = prepareRemoteQuery(query, provider.capabilities);
  if (!prepared.ok) throw Error("query");
  const session = value(
    await provider.open(query, prepared.queryKey, signal()),
  );
  const request: PretableRemoteExportRequest = {
    session,
    columns: ["id", "amount"],
    registryVersion: "orders@1",
    idempotencyKey: "retry-1",
  };
  const deliver = vi.fn();
  const storage = createMemoryArtifacts(deliver);
  const jobs = createOrdersExportJobs(provider, storage, { batchSize: 2 });
  return { provider, dataset, request, jobs, storage, deliver };
}

it("pins the server leaf order before a revision change, independent of collapsed branches and session release", async () => {
  const { provider, dataset, request, jobs, deliver } = await fixture();
  const first = value(await jobs.create(request, signal()));
  expect(first.state).toBe("queued");
  dataset.replace([]);
  await provider.release(request.session);
  expect(value(await jobs.create(request, signal())).jobId).toBe(first.jobId);
  await vi.advanceTimersByTimeAsync(50);
  const ready = value(await jobs.status(first.jobId, signal()));
  expect(ready).toMatchObject({
    state: "ready",
    recordCount: 7,
    queryKey: request.session.queryKey,
    resultToken: request.session.resultToken,
    format: "csv",
  });
  expect(ready).not.toHaveProperty("bytes");
  value(await jobs.download(first.jobId, signal()));
  expect(deliver.mock.calls[0]![0].join("")).toBe(
    "ID,Amount\r\nw1,30\r\nw2,30\r\nw3,20\r\nw4,20\r\ne1,40\r\ne2,\r\nn1,30",
  );
  jobs.dispose();
});

it("rejects unregistered columns, excluded fields, unsupported formatting and a reused key with different options", async () => {
  const { jobs, request } = await fixture();
  for (const patch of [
    { columns: ["tenant"] },
    { columns: ["customer"] },
    { columns: ["unregistered"] },
    { columns: [] },
    { columns: ["amount", "amount"] },
    { registryVersion: "orders@2" },
    { format: "custom" },
    { delimiter: "!" },
  ]) {
    expect(
      await jobs.create(
        { ...request, ...patch } as PretableRemoteExportRequest,
        signal(),
      ),
    ).toMatchObject({ ok: false });
  }
  const job = value(await jobs.create(request, signal()));
  expect(
    await jobs.create({ ...request, columns: ["amount"] }, signal()),
  ).toMatchObject({ ok: false, error: { code: "invalid-query" } });
  expect(value(await jobs.cancel(job.jobId, signal())).state).toBe("cancelled");
  await vi.advanceTimersByTimeAsync(100);
  expect(value(await jobs.status(job.jobId, signal())).state).toBe("cancelled");
  jobs.dispose();
});
it("serializes ordered fields, genuine negative numbers and formula-like text safely", async () => {
  const { jobs, request, deliver } = await fixture(ordersQuery, [
    { ...demoOrders[0]!, customerLabel: '=SUM(1;2)"\n', amount: -12 },
  ]);
  const job = value(
    await jobs.create(
      {
        ...request,
        columns: ["customerLabel", "amount"],
        delimiter: ";",
        bom: true,
      },
      signal(),
    ),
  );
  await vi.advanceTimersByTimeAsync(20);
  value(await jobs.download(job.jobId, signal()));
  expect(deliver.mock.calls[0]![0].join("")).toBe(
    `\ufeffCustomer;Amount\r\n"'=SUM(1;2)""\n";-12`,
  );
  jobs.dispose();
});
it("delivers a header-only file for no matches", async () => {
  const { jobs, request, deliver } = await fixture({
    ...ordersQuery,
    search: "no matches",
  });
  const job = value(await jobs.create(request, signal()));
  await vi.advanceTimersByTimeAsync(20);
  expect(value(await jobs.status(job.jobId, signal()))).toMatchObject({
    recordCount: 0,
  });
  value(await jobs.download(job.jobId, signal()));
  expect(deliver.mock.calls[0]![0].join("")).toBe("ID,Amount");
  jobs.dispose();
});

it("releases partial artifacts on cancellation, while completed jobs win a late cancellation", async () => {
  const { jobs, request, storage } = await fixture();
  const remove = vi.spyOn(storage, "remove");
  const first = value(await jobs.create(request, signal()));
  await vi.advanceTimersByTimeAsync(1);
  expect(value(await jobs.status(first.jobId, signal())).state).toBe("running");
  expect(value(await jobs.cancel(first.jobId, signal())).state).toBe(
    "cancelled",
  );
  expect(remove).toHaveBeenCalledWith(first.jobId);
  expect(await jobs.download(first.jobId, signal())).toMatchObject({
    ok: false,
  });
  const second = value(
    await jobs.create({ ...request, idempotencyKey: "new" }, signal()),
  );
  await vi.advanceTimersByTimeAsync(10);
  expect(value(await jobs.cancel(second.jobId, signal())).state).toBe("ready");
  value(await jobs.download(second.jobId, signal()));
  jobs.dispose();
  expect(vi.getTimerCount()).toBe(0);
});

it("caps retained jobs, expires files and frees capacity for a new key", async () => {
  const { request, provider, storage, deliver } = await fixture();
  const jobs = createOrdersExportJobs(provider, storage, {
    ttlMs: 10,
    maxJobs: 1,
  });
  const first = value(await jobs.create(request, signal()));
  const next = { ...request, idempotencyKey: "another" };
  expect(await jobs.create(next, signal())).toMatchObject({
    ok: false,
    error: { code: "transient" },
  });
  await vi.advanceTimersByTimeAsync(10);
  expect(await jobs.download(first.jobId, signal())).toMatchObject({
    ok: false,
    error: { code: "expired" },
  });
  expect(await jobs.status(first.jobId, signal())).toMatchObject({
    ok: false,
    error: { code: "expired" },
  });
  expect(value(await jobs.create(next, signal())).jobId).not.toBe(first.jobId);
  expect(deliver).not.toHaveBeenCalled();
  jobs.dispose();
});

it("drops partial bytes on storage failure and never delivers a truncated download", async () => {
  const { request, provider, deliver } = await fixture();
  const storage = createMemoryArtifacts(deliver, 12);
  const jobs = createOrdersExportJobs(provider, storage);
  const first = value(await jobs.create(request, signal()));
  await vi.advanceTimersByTimeAsync(10);
  expect(value(await jobs.status(first.jobId, signal())).state).toBe("failed");
  expect(await jobs.download(first.jobId, signal())).toMatchObject({
    ok: false,
  });
  expect(deliver).not.toHaveBeenCalled();
  expect(() => storage.append("new", "a".repeat(12))).not.toThrow();
  jobs.dispose();
});

it.each(["status", "download", "cancel", "create"] as const)(
  "rechecks authorization on %s and discards protected files",
  async (action) => {
    const { request, dataset, storage, jobs, deliver } = await fixture();
    const remove = vi.spyOn(storage, "remove");
    const job = value(await jobs.create(request, signal()));
    await vi.advanceTimersByTimeAsync(10);
    dataset.revokeAuth();
    const reply =
      action === "create"
        ? await jobs.create(request, signal())
        : await jobs[action](job.jobId, signal());
    expect(reply).toMatchObject({ ok: false, error: { code: "unauthorized" } });
    expect(remove).toHaveBeenCalledWith(job.jobId);
    expect(deliver).not.toHaveBeenCalled();
    jobs.dispose();
  },
);

it("rejects aborted, out-of-projection, mismatched and expired requests before pinning", async () => {
  const { request, dataset, jobs } = await fixture({
    ...ordersQuery,
    projection: ["id"],
  });
  const permitted = { ...request, columns: ["id"] };
  expect(await jobs.create(permitted, AbortSignal.abort())).toMatchObject({
    ok: false,
    error: { code: "cancelled" },
  });
  expect(await jobs.create(request, signal())).toMatchObject({
    ok: false,
    error: { code: "unsupported-query" },
  });
  expect(
    await jobs.create(
      { ...permitted, session: { ...request.session, resultToken: "wrong" } },
      signal(),
    ),
  ).toMatchObject({ ok: false, error: { code: "invalid-query" } });
  dataset.replace([]);
  expect(await jobs.create(permitted, signal())).toMatchObject({
    ok: false,
    error: { code: "expired" },
  });
  jobs.dispose();
});

it("exports 10,000 sorted leaves from collapsed groups while the grid retains one group", async () => {
  const size = 10_000;
  const rows = Array.from({ length: size }, (_, i) => ({
    ...demoOrders[0]!,
    id: "row-" + i,
    amount: (i * 7919) % size,
  }));
  const dataset = createOrdersDataset(rows, size);
  const provider = createOrdersProvider(dataset, { maxStoredRows: size * 2 });
  const reads = vi.spyOn(provider, "read");
  const deliver = vi.fn();
  const jobs = createOrdersExportJobs(provider, createMemoryArtifacts(deliver));
  const model = createRemoteModel(provider, {
    blockSize: 1,
    exportAdapter: jobs,
  });
  const opening = model.setQuery(ordersQuery);
  // Advance the model's cooperative preparation tasks as well as job timers.
  await vi.advanceTimersByTimeAsync(100);
  await opening;
  const before = model.getSnapshot();
  expect(before.residentGroupCount).toBe(1);
  expect(before.residentLeafCount).toBe(0);
  const handle = model.exportJob!;
  await handle.start({
    idempotencyKey: "large",
    columns: ["id"],
    registryVersion: ordersQuery.registryVersion,
  });
  await vi.advanceTimersByTimeAsync(1100);
  expect(handle.getSnapshot().job).toMatchObject({
    state: "ready",
    recordCount: size,
  });
  await handle.download();
  const csv = deliver.mock.calls[0]![0].join("");
  expect(csv.split("\r\n")).toEqual([
    "ID",
    ...rows.sort((a, b) => b.amount - a.amount).map((row) => row.id),
  ]);
  expect(model.getSnapshot()).toBe(before);
  expect(reads).toHaveBeenCalledTimes(1);
  model.dispose();
  jobs.dispose();
}, 15000);

it("honors cancellation during a page read before appending any bytes", async () => {
  const { dataset, jobs, storage, request } = await fixture();
  const write = vi.spyOn(storage, "append");
  const job = value(await jobs.create(request, signal()));
  dataset.afterNextRead(() => {
    void jobs.cancel(job.jobId, signal());
  });
  await vi.advanceTimersByTimeAsync(30);
  expect(value(await jobs.status(job.jobId, signal())).state).toBe("cancelled");
  expect(write).not.toHaveBeenCalled();
  jobs.dispose();
});

it("removes cached groups and summaries if the download revokes the current session", async () => {
  const dataset = createOrdersDataset();
  const provider = createOrdersProvider(dataset);
  const deliver = vi.fn();
  const jobs = createOrdersExportJobs(provider, createMemoryArtifacts(deliver));
  const model = createRemoteModel(provider, { exportAdapter: jobs });
  const opening = model.setQuery(ordersQuery);
  await vi.advanceTimersByTimeAsync(100);
  await opening;
  const fetching = model.requestSummary("filtered");
  await vi.advanceTimersByTimeAsync(100);
  await fetching;
  expect(model.getSnapshot().getSummary("filtered").state).toBe("ready");
  expect(model.getSnapshot().residentGroupCount).toBeGreaterThan(0);
  const handle = model.exportJob!;
  await handle.start({
    idempotencyKey: "auth",
    columns: ["id"],
    registryVersion: ordersQuery.registryVersion,
  });
  await vi.advanceTimersByTimeAsync(1100);
  expect(handle.getSnapshot().job?.state).toBe("ready");
  dataset.revokeAuth();
  await handle.download();
  expect(deliver).not.toHaveBeenCalled();
  expect(model.getSnapshot().getSummary("filtered").state).not.toBe("ready");
  expect(model.getSnapshot().residentCount).toBe(0);
  expect(model.getStatus().state).toBe("error");
  expect(handle.getSnapshot().job).toBeUndefined();
  model.dispose();
  jobs.dispose();
});
