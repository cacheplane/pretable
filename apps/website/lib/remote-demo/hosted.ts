import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import {
  canonicalRemoteRoute,
  prepareRemoteQuery,
  type PretableRemoteError,
  type PretableRemoteExportJob,
  type PretableRemoteRange,
  type PretableRemoteRangeRequest,
  type PretableRemoteResult,
  type PretableRemoteSession,
  type PretableRemoteSummary,
} from "@pretable/core";
import { demoKey } from "./deployment-key";
import { aggregateOrders, orderTree, type OrderRow } from "./evaluate";
import { csvField, headers } from "./export-jobs";
import {
  hostedCapabilities,
  hostedExport,
  type OrdersQuery,
} from "../../content/examples/remote-grouped/contract";
import { base, resultToken, variants } from "./hosted-data";

const ownerName = "orders-browser";
const jobName = "orders-export";
const sessionTTL = 600_000;
const jobTTL = 120_000;
const noStore = { "Cache-Control": "no-store" };
type Input = Record<string, unknown>;

function fields(value: unknown, ...keys: string[]): value is Input {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).every((key) => keys.includes(key))
  );
}

function fail(
  code: PretableRemoteError["code"],
  scope: "range" | "session" = "session",
) {
  const error: PretableRemoteError =
    code === "unauthorized" ? { code, scope } : { code };
  const status =
    code === "unauthorized"
      ? 403
      : code === "expired"
        ? 410
        : code === "timeout"
          ? 504
          : 400;
  return NextResponse.json<PretableRemoteResult<never>>(
    { ok: false, error },
    { status, headers: noStore },
  );
}
function ok<T>(value: T) {
  return NextResponse.json<PretableRemoteResult<T>>(
    { ok: true, value },
    { headers: noStore },
  );
}

function sign(...parts: unknown[]) {
  return createHmac("sha256", demoKey())
    .update(JSON.stringify([resultToken, ...parts]))
    .digest("base64url");
}
function matches(actual: string, expected: string) {
  const a = Buffer.from(actual);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function cookie(
  request: NextRequest,
  response: NextResponse,
  name: string,
  value: string,
) {
  response.cookies.set(name, value, {
    httpOnly: true,
    sameSite: "strict",
    secure: request.nextUrl.protocol === "https:",
    path: "/api/docs",
  });
  return response;
}

// Read the stream with an actual byte limit, including chunked requests.
async function body(request: NextRequest): Promise<Input | undefined> {
  const type = request.headers.get("content-type")?.split(";")[0];
  const form = type === "application/x-www-form-urlencoded";
  if (!request.body || (!form && type !== "application/json")) return;
  const reader = request.body.getReader();
  let size = 0;
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.byteLength) > 16384) {
      void reader.cancel();
      return;
    }
    chunks.push(value);
  }
  const text = Buffer.concat(chunks).toString();
  if (form) {
    const data = new URLSearchParams(text);
    if (
      data.size === 2 &&
      data.get("action") === "download" &&
      data.has("jobId")
    )
      return Object.fromEntries(data);
    return;
  }
  const data = JSON.parse(text);
  if (
    data &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    typeof data.action === "string" &&
    data.action !== "download"
  )
    return data;
}

function open(request: NextRequest, data: Input, owner?: string) {
  if (!fields(data, "action", "query", "queryKey"))
    return fail("invalid-query");
  const query = data.query as OrdersQuery;
  const prepared = prepareRemoteQuery(query, hostedCapabilities);
  if (!prepared.ok) return fail(prepared.error.code);
  if (query.authScope !== "demo" || query.source !== "orders")
    return fail("unauthorized");
  if (prepared.queryKey !== data.queryKey) return fail("invalid-query");
  const item = variants.find((item) => item.queryKey === prepared.queryKey);
  if (!item) return fail("unsupported-query");
  const identity = owner ?? randomUUID();
  const nonce = randomUUID();
  const expiresAt = Date.now() + sessionTTL;
  const sessionId =
    nonce + "." + sign("session", identity, nonce, item.queryKey, expiresAt);
  const response = ok<PretableRemoteSession>({
    sessionId,
    queryKey: item.queryKey,
    resultToken,
    rootCount: item.rootCount,
    expiresAt,
  });
  return owner
    ? response
    : cookie(
        request,
        response,
        ownerName,
        identity + "." + sign("owner", identity),
      );
}

export async function handleDemo(
  request: NextRequest,
  api: "browse" | "export",
) {
  const host = request.headers.get("host") ?? request.nextUrl.host;
  if (request.headers.get("origin") !== request.nextUrl.protocol + "//" + host)
    return fail("unauthorized");
  const data = await body(request).catch(() => undefined);
  if (!data) return fail("invalid-query");
  const browser = request.cookies.get(ownerName)?.value;
  const id = browser?.split(".")[0];
  const owner =
    id && matches(browser!, id + "." + sign("owner", id)) ? id : undefined;
  if (api === "browse" && data.action === "open")
    return open(request, data, owner);
  if (!owner) return fail("unauthorized");

  const { action } = data;
  if (api === "export" && action !== "create") {
    if (
      !fields(data, "action", "jobId") ||
      typeof data.jobId !== "string" ||
      typeof action !== "string" ||
      !["status", "cancel", "check-download", "download"].includes(action)
    )
      return fail("invalid-query");
    return jobResponse(request, owner, data.jobId, action);
  }

  const range = api === "browse" && action === "read";
  const summary = api === "browse" && action === "summary";
  const creation = api === "export" && action === "create";
  if (!(
    (range && fields(data, "action", "request", "simulate")) ||
    (summary && fields(data, "action", "session", "scope")) ||
    (creation && fields(data, "action", "request"))
  ))
    return fail("invalid-query");
  const input = data.request;
  const session = summary
    ? data.session
    : range
      ? input
      : (input as Input | null)?.session;
  if (
    !fields(
      session,
      "sessionId",
      "queryKey",
      "resultToken",
      "rootCount",
      "expiresAt",
      ...(range ? ["start", "end", "route"] : []),
    ) ||
    typeof session.sessionId !== "string" ||
    typeof session.expiresAt !== "number"
  )
    return fail("invalid-query");
  const index = variants.findIndex((v) => v.queryKey === session.queryKey);
  const item = variants[index];
  if (
    !item ||
    session.resultToken !== resultToken ||
    item.rootCount !== session.rootCount
  )
    return fail("invalid-query");
  const { query, queryKey, rows, rootCount } = item;
  const { sessionId, expiresAt } = session;
  const [nonce] = sessionId.split(".");
  if (
    !matches(
      sessionId,
      nonce + "." + sign("session", owner, nonce, queryKey, expiresAt),
    )
  )
    return fail("unauthorized");
  if (expiresAt <= Date.now()) return fail("expired");
  if (creation) {
    if (
      !fields(
        input,
        "session",
        "idempotencyKey",
        "columns",
        "registryVersion",
      ) ||
      input.registryVersion !== hostedExport.registryVersion ||
      !Array.isArray(input.columns) ||
      input.columns.length !== hostedExport.columns.length ||
      input.columns.some((column, i) => column !== hostedExport.columns[i])
    )
      return fail("unsupported-query");
    const key = input.idempotencyKey;
    if (typeof key !== "string" || !key || key.length > 256)
      return fail("invalid-query");
    return jobResponse(
      request,
      owner,
      sign("job", owner, sessionId, key),
      "create",
      index,
    );
  }
  if (summary) {
    const scope = data.scope;
    if (scope !== "filtered" && scope !== "all") return fail("invalid-query");
    return ok<PretableRemoteSummary>({
      sessionId,
      queryKey,
      resultToken,
      scope,
      registryVersion: query.registryVersion,
      aggregateIds: query.aggregates.map((a) => a.id),
      authority: "server",
      completeness: "complete",
      values: aggregateOrders(scope === "all" ? base : rows, query),
    });
  }
  const { start, end, route } = input as PretableRemoteRangeRequest;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end <= start ||
    end - start > hostedCapabilities.maxRangeSize
  )
    return fail("invalid-query");
  let routeKey: string;
  try {
    routeKey = canonicalRemoteRoute(route);
  } catch {
    return fail("invalid-query");
  }
  const entries = orderTree(rows, query).branches.get(routeKey);
  if (!entries) return fail("invalid-query");
  if (data.simulate === "timeout" || data.simulate === "expired")
    return fail(data.simulate);
  if (data.simulate !== undefined) return fail("invalid-query");
  return ok<PretableRemoteRange<OrderRow>>({
    sessionId,
    queryKey,
    resultToken,
    expiresAt,
    rootCount,
    route,
    start,
    end,
    siblingCount: entries.length,
    entries: entries.slice(start, end),
  });
}

// One current job per browser. A signed receipt carries its query, creation time
// and best-effort cancellation across functions. No worker or retained file:
// readiness is time-based and the bounded CSV is rendered only on delivery.
function jobResponse(
  request: NextRequest,
  owner: string,
  jobId: string,
  action: string,
  index?: number,
) {
  const receipt = request.cookies.get(jobName)?.value;
  const [previous, stamp, variant, state] = receipt?.split(".") ?? [];
  const fresh = action === "create" && previous !== jobId;
  const createdAt = fresh ? Date.now() : Number(stamp);
  const selected = fresh ? index! : Number(variant);
  function signed(status: string) {
    const payload = [jobId, createdAt, selected, status].join(".");
    return payload + "." + sign("receipt", owner, payload);
  }
  // A later export in another tab replaces the receipt. The browser still
  // owns its session, so reject only the job and leave the grid intact.
  if (!fresh && (!receipt || !state || !matches(receipt, signed(state))))
    return fail("unauthorized", "range");
  const expiresAt = createdAt + jobTTL;
  if (Date.now() >= expiresAt) return fail("expired");
  const { queryKey, rows, query } = variants[selected]!;
  const ready = Date.now() >= createdAt + 750;
  const cancelled =
    (!fresh && state === "cancelled") || (action === "cancel" && !ready);
  const filename = "orders.csv";
  if (action === "check-download" || action === "download") {
    if (cancelled) return fail("cancelled");
    if (!ready) return fail("invalid-query");
    if (action === "check-download") return ok(null);
    const { columns } = hostedExport;
    const csv = [
      columns.map((c) => headers[c]).join(","),
      ...orderTree(rows, query).leaves.map((row) =>
        columns.map((c) => csvField(row[c], ",")).join(","),
      ),
    ].join("\r\n");
    return new NextResponse(csv, {
      headers: {
        ...noStore,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="' + filename + '"',
      },
    });
  }
  const identity = { jobId, createdAt, queryKey, resultToken };
  const response = ok<PretableRemoteExportJob>(
    cancelled || !ready
      ? { ...identity, state: cancelled ? "cancelled" : "queued" }
      : {
          ...identity,
          state: "ready",
          expiresAt,
          recordCount: rows.length,
          format: "csv",
          filename,
        },
  );
  return fresh || (action === "cancel" && cancelled)
    ? cookie(
        request,
        response,
        jobName,
        signed(cancelled ? "cancelled" : "active"),
      )
    : response;
}
