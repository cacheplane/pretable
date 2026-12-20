import { expect, it, vi } from "vitest";
import { createRemoteModel } from "../create-remote-model";
import type {
  PretableRemoteExportAdapter,
  PretableRemoteProvider,
} from "../types";
import {
  capabilities,
  query,
  session,
  type Row,
  type Columns,
} from "./fixtures/responses";

const options = {
  columns: ["value"],
  idempotencyKey: "test",
  registryVersion: "1",
};
function setup() {
  let counter = 0;
  const provider: PretableRemoteProvider<Row, Columns> = {
    capabilities,
    async open(_, queryKey) {
      return {
        ok: true,
        value: {
          ...session,
          queryKey,
          sessionId: String(++counter),
          rootCount: 0,
        },
      };
    },
    async read(request) {
      return { ok: true, value: { ...request, siblingCount: 0, entries: [] } };
    },
    summary: vi.fn(),
    release: vi.fn(async () => {}),
  };
  const adapter: PretableRemoteExportAdapter = {
    async create({ session }) {
      return {
        ok: true,
        value: {
          jobId: "job",
          createdAt: 1,
          queryKey: session.queryKey,
          resultToken: session.resultToken,
          state: "queued",
        },
      };
    },
    status: vi.fn(),
    download: vi.fn(),
    cancel: vi.fn(),
  };
  const model = createRemoteModel(provider, { exportAdapter: adapter });
  return { provider, adapter, model, job: model.exportJob! };
}

it("keeps a captured job across refresh and same-scope query changes without loading extra ranges", async () => {
  const { provider, model, adapter, job } = setup();
  const reads = vi.spyOn(provider, "read");
  const creates = vi.spyOn(adapter, "create");
  await model.setQuery(query);
  await job.start(options);
  const captured = job.getSnapshot();
  expect(captured.request?.session.sessionId).toBe("1");
  await model.refresh();
  await model.setQuery({ ...query, search: "new" });
  expect(job.getSnapshot()).toBe(captured);
  expect(creates).toHaveBeenCalledTimes(1);
  expect(reads).toHaveBeenCalledTimes(3);
  model.dispose();
  expect(job.getSnapshot()).toEqual({ state: "idle" });
  expect(adapter.cancel).not.toHaveBeenCalled();
});

it.each([{ source: "other" }, { authScope: "other" }, { authScope: "" }])(
  "clears protected controls before release for %o",
  async (patch) => {
    const { provider, model, job } = setup();
    await model.setQuery(query);
    await job.start(options);
    const observed: string[] = [];
    provider.release = async () => {
      observed.push(job.getSnapshot().state);
    };
    await model.setQuery({ ...query, ...patch });
    expect(observed).toEqual(["idle"]);
    expect(job.getSnapshot()).toEqual({ state: "idle" });
    model.dispose();
  },
);
it("clears the job on denial during refresh", async () => {
  const { provider, model, job } = setup();
  await model.setQuery(query);
  await job.start(options);
  provider.open = async () => ({
    ok: false,
    error: { code: "unauthorized", scope: "session" },
  });
  await model.refresh();
  expect(job.getSnapshot()).toEqual({ state: "idle" });
  model.dispose();
});

it("publishes the replacement scope before a job listener can reenter with the same query", async () => {
  const { provider, model, job } = setup();
  await model.setQuery(query);
  await job.start(options);
  const replacement = { ...query, authScope: "other" };
  const statuses: string[] = [];
  job.subscribe(() => {
    if (job.getSnapshot().state === "idle") {
      statuses.push(model.getStatus().state);
      void model.setQuery(replacement);
    }
  });
  await model.setQuery(replacement);
  expect(statuses).toEqual(["loading"]);
  expect(provider.release).toHaveBeenCalledTimes(1);
  expect(model.getStatus()).toMatchObject({
    state: "ready",
    session: { sessionId: "2" },
  });
  model.dispose();
});

it("purges protected controls and the view before release on denial", async () => {
  const { provider, model, job } = setup();
  await model.setQuery(query);
  await job.start(options);
  const observed: string[] = [];
  provider.release = async () => {
    observed.push(model.getStatus().state, job.getSnapshot().state);
  };
  provider.summary = async () => ({
    ok: false,
    error: { code: "unauthorized", scope: "session" },
  });
  await model.requestSummary("filtered");
  expect(observed).toEqual(["error", "idle"]);
  model.dispose();
});

it.each(["current", "retiring", "replaced"] as const)(
  "applies export revocation only to its %s session",
  async (phase) => {
    const { model, job, adapter } = setup();
    await model.setQuery(query);
    let deny!: () => void;
    adapter.create = () =>
      new Promise((resolve) => {
        deny = () =>
          resolve({
            ok: false,
            error: { code: "unauthorized", scope: "session" },
          });
      });
    const creating = job.start(options);
    if (phase === "replaced") await model.refresh();
    if (phase === "retiring") await model.setQuery({ ...query, locale: "" });
    deny();
    await creating;
    if (phase === "replaced")
      expect(model.getStatus()).toMatchObject({
        state: "ready",
        session: { sessionId: "2" },
      });
    else expect(model.getStatus().state).toBe("error");
    expect(job.getSnapshot().request).toBeUndefined();
    model.dispose();
  },
);
