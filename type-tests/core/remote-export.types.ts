import {
  createRemoteModel,
  type PretableRemoteProvider,
  type PretableRemoteExportAdapter,
} from "@pretable/core";
declare const provider: PretableRemoteProvider<{ id: string }, readonly []>;
declare const exportAdapter: PretableRemoteExportAdapter;
const model = createRemoteModel(provider, { exportAdapter });
const options = {
  idempotencyKey: "request",
  registryVersion: "1",
  columns: ["id"],
} as const;
model.exportJob?.start(options);
// @ts-expect-error The model captures the accepted session.
model.exportJob?.start({ ...options, session: {} });
// @ts-expect-error A client formatter cannot be sent to the backend.
model.exportJob?.start({ ...options, format: () => "" });
const job = model.exportJob?.getSnapshot().job;
if (job?.state === "ready") {
  const count: number = job.recordCount;
  void count;
  // @ts-expect-error The artifact is delivered outside grid memory.
  void job.bytes;
}
