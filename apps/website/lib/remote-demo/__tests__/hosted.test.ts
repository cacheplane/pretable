// @vitest-environment node
import { prepareRemoteQuery, type PretableRemoteSession } from "@pretable/core";
import { NextRequest } from "next/server";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { POST as browse } from "../../../app/api/docs/remote/route";
import { POST as exportsApi } from "../../../app/api/docs/remote-export/route";
import {
  hostedQuery,
  hostedCapabilities,
  hostedExport,
} from "../../../content/examples/remote-grouped/contract";

function openBody(region = "", direction: "asc" | "desc" = "desc") {
  const query = hostedQuery(region, direction);
  const prepared = prepareRemoteQuery(query, hostedCapabilities);
  if (!prepared.ok) throw Error("Invalid query");
  return { action: "open", query, queryKey: prepared.queryKey };
}

const origin = "https://docs.example";
beforeEach(() => {
  vi.stubEnv("PRETABLE_DEMO_KEY", "a".repeat(64));
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

function browser() {
  const cookies = new Map<string, string>();
  async function post(handler: typeof browse, body: unknown, headers = {}) {
    const form = body instanceof URLSearchParams;
    const request = new NextRequest(
      origin + "/api/docs/" + (handler === browse ? "remote" : "remote-export"),
      {
        method: "POST",
        headers: {
          origin,
          cookie: [...cookies]
            .map(([name, value]) => name + "=" + value)
            .join("; "),
          "content-type": form
            ? "application/x-www-form-urlencoded"
            : "application/json",
          ...headers,
        },
        body: form ? body : JSON.stringify(body),
      },
    );
    const response = await handler(request);
    for (const cookie of response.headers.getSetCookie()) {
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Strict/i);
      expect(cookie).toMatch(/Secure/i);
      const [key, value] = cookie.split(";")[0]!.split("=");
      cookies.set(key!, value!);
    }
    expect(response.headers.get("cache-control")).toContain("no-store");
    return response;
  }
  async function ok(handler: typeof browse, body: unknown) {
    const response = await post(handler, body);
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.ok).toBe(true);
    return result.value;
  }
  async function reject(
    handler: typeof browse,
    body: unknown,
    code: string,
    headers = {},
  ) {
    const response = await post(handler, body, headers);
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(await response.json()).toMatchObject({ ok: false, error: { code } });
  }
  function open(
    region = "",
    direction: "asc" | "desc" = "desc",
  ): Promise<PretableRemoteSession> {
    return ok(browse, openBody(region, direction));
  }
  return { cookies, post, ok, reject, open };
}

function read(session: PretableRemoteSession, extra = {}) {
  return {
    action: "read",
    request: { ...session, route: [], start: 0, end: 20, ...extra },
  };
}
function create(session: PretableRemoteSession, extra = {}) {
  return {
    action: "create",
    request: { session, idempotencyKey: "first", ...hostedExport, ...extra },
  };
}
const download = (jobId: string) =>
  new URLSearchParams({ action: "download", jobId });

it("reconstructs an authorized grouped result, ranges and summaries on separate requests", async () => {
  const page = browser();
  const session = await page.open("East", "asc");
  expect(session.rootCount).toBe(1);
  expect(page.cookies.size).toBe(1);
  const root = await page.ok(browse, read(session));
  expect(root.entries).toMatchObject([
    { kind: "group", label: "East", leafCount: 60 },
  ]);
  const customers = await page.ok(
    browse,
    read(session, { route: root.entries[0].route }),
  );
  const route = customers.entries[0].route;
  const rows = await page.ok(
    browse,
    read(session, { route, start: 1, end: 3 }),
  );
  expect(rows.entries).toHaveLength(2);
  expect(rows.entries[0].row.amount).toBeLessThan(rows.entries[1].row.amount);
  expect(rows.entries[0].row).not.toHaveProperty("tenant");
  const summary = (scope: string) =>
    page.ok(browse, { action: "summary", session, scope });
  const filtered = await summary("filtered");
  const all = await summary("all");
  expect(filtered.values).toEqual(root.entries[0].aggregates);
  const fresh = await page.open();
  const groups = await page.ok(browse, read(fresh));
  expect(fresh.rootCount).toBe(4);
  expect(all.values["amount.sum@1"].value).toBe(
    groups.entries.reduce(
      (sum: number, group: (typeof root.entries)[number]) =>
        sum + group.aggregates["amount.sum@1"].value,
      0,
    ),
  );
  expect((await page.open()).sessionId).not.toBe(fresh.sessionId);
});

it("bounds the wire request and only opens known queries for same-origin callers", async () => {
  const page = browser();
  const body = openBody();
  await page.reject(browse, body, "unauthorized", {
    origin: "https://other.example",
  });
  await page.reject(
    browse,
    { ...body, queryKey: "x".repeat(17000) },
    "invalid-query",
  );
  await page.reject(browse, { ...body, queryKey: "tampered" }, "invalid-query");
  await page.reject(
    browse,
    { ...body, query: { ...body.query, authScope: "other" } },
    "unauthorized",
  );
  await page.reject(
    browse,
    { ...body, query: { ...body.query, projection: ["tenant"] } },
    "unsupported-query",
  );
  await page.reject(browse, openBody("Mars"), "unsupported-query");
  expect(page.cookies.size).toBe(0);
});

it("validates route, session, range bounds, summary scope and demo failure scenarios", async () => {
  const page = browser(),
    other = browser();
  const session = await page.open();
  await other.open();
  for (const body of [
    read(session),
    { action: "summary", session, scope: "all" },
  ]) {
    await other.reject(browse, body, "unauthorized");
  }
  await other.reject(exportsApi, create(session), "unauthorized");
  for (const extra of [
    { start: -1 },
    { end: 21 },
    { end: 1.5 },
    { route: [{ columnId: "region", key: "Unknown" }] },
    { resultToken: "forged" },
    { rootCount: 5 },
    { queryKey: openBody("East").queryKey },
  ]) {
    await page.reject(browse, read(session, extra), "invalid-query");
  }
  await page.reject(
    browse,
    { action: "summary", session, scope: "tenant" },
    "invalid-query",
  );
  for (const simulate of ["timeout", "expired"]) {
    await page.reject(browse, { ...read(session), simulate }, simulate);
  }
  vi.setSystemTime(session.expiresAt!);
  await page.reject(browse, read(session), "expired");
  await page.reject(exportsApi, create(session), "expired");
});

it("exports all matching leaves in order without loading a single page, even after session expiry", async () => {
  const page = browser();
  const session = await page.open("East");
  vi.setSystemTime(session.expiresAt! - 1000);
  const start = create(session);
  const job = await page.ok(exportsApi, start);
  expect(job.state).toBe("queued");
  expect(job.jobId.length).toBeLessThanOrEqual(256);
  expect(await page.ok(exportsApi, start)).toEqual(job);
  vi.setSystemTime(session.expiresAt! + 1);
  const status = { action: "status", jobId: job.jobId };
  const ready = await page.ok(exportsApi, status);
  expect(ready).toMatchObject({ ...job, state: "ready", recordCount: 60 });
  await page.ok(exportsApi, { ...status, action: "check-download" });
  const response = await page.post(exportsApi, download(job.jobId));
  expect(response.headers.get("Content-Disposition")).toMatch(
    /attachment.*orders.csv/,
  );
  const [header, ...lines] = (await response.text()).split("\r\n");
  expect(header).toBe("ID,Region,Customer,Amount");
  expect(lines).toHaveLength(60);
  expect(lines.every((line) => line.includes(",East,"))).toBe(true);
  expect(Number(lines[0]!.split(",").at(-1))).toBeGreaterThan(
    Number(lines[1]!.split(",").at(-1)),
  );
  vi.setSystemTime(ready.expiresAt);
  for (const body of [
    status,
    { ...status, action: "check-download" },
    download(job.jobId),
  ])
    await page.reject(exportsApi, body, "expired");
});

it("enforces export registry, owner, handle integrity and cancellation on every path", async () => {
  const page = browser(),
    other = browser();
  const session = await page.open();
  for (const extra of [
    { columns: ["tenant"] },
    { registryVersion: "other" },
    { delimiter: ";" },
  ]) {
    await page.reject(exportsApi, create(session, extra), "unsupported-query");
  }
  const { jobId } = await page.ok(exportsApi, create(session));
  await other.ok(exportsApi, create(await other.open()));
  for (const id of [jobId, jobId + "x"]) {
    for (const body of [
      { action: "status", jobId: id },
      { action: "cancel", jobId: id },
      { action: "check-download", jobId: id },
      download(id),
    ])
      await (id === jobId ? other : page).reject(
        exportsApi,
        body,
        "unauthorized",
      );
  }
  expect(await page.ok(exportsApi, { action: "cancel", jobId })).toMatchObject({
    state: "cancelled",
  });
  expect(await page.ok(exportsApi, { action: "status", jobId })).toMatchObject({
    state: "cancelled",
  });
  await page.reject(exportsApi, download(jobId), "cancelled");
});

it("rejects malformed queries and empty ranges", async () => {
  const page = browser();
  await page.reject(browse, { action: "open", query: null }, "invalid-query");
  const session = await page.open();
  await page.reject(browse, read(session, { end: 0 }), "invalid-query");
});

it("rejects malformed session IDs", async () => {
  const page = browser();
  const session = await page.open();
  await page.reject(
    browse,
    read(session, { sessionId: "é." + "a".repeat(42) }),
    "unauthorized",
  );
});

it("requires an exact action and only accepts form downloads", async () => {
  const page = browser();
  const session = await page.open();
  const { jobId } = await page.ok(exportsApi, create(session));
  for (const action of [["status"], { toString: null }, "download"]) {
    await page.reject(exportsApi, { action, jobId }, "invalid-query");
  }
});

it("validates both cookie signatures and survives a cold start within the deployment", async () => {
  const page = browser();
  const session = await page.open();
  const { jobId } = await page.ok(exportsApi, create(session));
  vi.resetModules();
  const { POST } = await import("../../../app/api/docs/remote-export/route");
  const status = { action: "status", jobId };
  expect(await page.ok(POST, status)).toMatchObject({ jobId, state: "queued" });
  vi.setSystemTime(Date.now() + 1000);
  const response = await page.post(POST, download(jobId));
  expect(response.headers.get("Content-Disposition")).toMatch(
    /attachment.*orders.csv/,
  );
  const [header, ...rows] = (await response.text()).split("\r\n");
  expect(header).toBe("ID,Region,Customer,Amount");
  expect(rows).toHaveLength(240);
  expect(rows.join(" ")).not.toContain("Private");
  for (const [key, value] of page.cookies) {
    page.cookies.set(key, value + ".extra");
    await page.reject(POST, status, "unauthorized");
    page.cookies.set(key, value);
  }
  vi.stubEnv("PRETABLE_DEMO_KEY", "b".repeat(64));
  await page.reject(POST, status, "unauthorized");
  await page.reject(browse, read(session), "unauthorized");
});

it("guards a pending job, replaces the previous receipt and expires independently from browsing", async () => {
  const page = browser();
  const session = await page.open();
  const first = await page.ok(exportsApi, create(session));
  await page.reject(exportsApi, download(first.jobId), "invalid-query");
  const second = await page.ok(
    exportsApi,
    create(session, { idempotencyKey: "second" }),
  );
  const replaced = await page.post(exportsApi, {
    action: "status",
    jobId: first.jobId,
  });
  expect(await replaced.json()).toMatchObject({
    ok: false,
    error: { code: "unauthorized", scope: "range" },
  });
  await page.reject(exportsApi, download(first.jobId), "unauthorized");
  vi.setSystemTime(second.createdAt + 121000);
  await page.reject(exportsApi, download(second.jobId), "expired");
  expect((await page.ok(browse, read(session))).entries).toHaveLength(4);
});
