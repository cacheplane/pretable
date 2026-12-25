import type {
  PretableRemoteExportAdapter,
  PretableRemoteProvider,
  PretableRemoteResult,
  PretableRemoteSignal,
} from "@pretable/core";
import {
  hostedCapabilities,
  type OrderRow,
  type OrdersColumns,
} from "./contract";

const browse = "/api/docs/remote";
const jobs = "/api/docs/remote-export";
const cancelled = { ok: false, error: { code: "cancelled" } } as const;
const invalid = { ok: false, error: { code: "invalid-response" } } as const;

// Bound decoded bytes even when Content-Length is absent or compressed.
// These routes return small JSON envelopes, including on 4xx and 504.
export async function post<T>(
  url: string,
  body: object,
  signal: PretableRemoteSignal,
): Promise<PretableRemoteResult<T>> {
  if (signal.aborted) return cancelled;
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener("abort", abort, { once: true });
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const reader = response.body?.getReader();
    if (!reader) return invalid;
    const decoder = new TextDecoder();
    let text = "";
    let bytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 64 * 1024) {
        await reader.cancel();
        return invalid;
      }
      text += decoder.decode(value, { stream: true });
    }
    const result: PretableRemoteResult<T> = JSON.parse(text + decoder.decode());
    if (result?.ok === false && typeof result.error?.code === "string")
      return result;
    return response.ok && result?.ok === true && "value" in result
      ? result
      : invalid;
  } catch (error) {
    if (signal.aborted) return cancelled;
    return error instanceof SyntaxError
      ? invalid
      : { ok: false, error: { code: "transient" } };
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

export type Simulation = "timeout" | "expired";

export function createProvider(
  onRead: (child: boolean) => Simulation | undefined,
): PretableRemoteProvider<OrderRow, OrdersColumns> {
  return {
    capabilities: hostedCapabilities,
    open: (query, queryKey, signal) =>
      post(browse, { action: "open", query, queryKey }, signal),
    read: (request, signal) =>
      post(
        browse,
        { action: "read", request, simulate: onRead(request.route.length > 0) },
        signal,
      ),
    summary: (session, scope, signal) =>
      post(browse, { action: "summary", session, scope }, signal),
    // The server keeps no session resources for this immutable fixture.
    release: async () => {},
  };
}

export function createExportAdapter(
  target: string,
): PretableRemoteExportAdapter {
  return {
    create: (request, signal) =>
      post(jobs, { action: "create", request }, signal),
    status: (jobId, signal) => post(jobs, { action: "status", jobId }, signal),
    cancel: (jobId, signal) => post(jobs, { action: "cancel", jobId }, signal),
    async download(jobId, signal) {
      const result = await post<null>(
        jobs,
        { action: "check-download", jobId },
        signal,
      );
      if (!result.ok) return result;
      if (result.value !== null) return invalid;
      if (signal.aborted) return cancelled;

      // Let the browser handle Content-Disposition. The receipt stays in
      // the POST body and the CSV never enters JavaScript memory.
      const form = document.createElement("form");
      form.hidden = true;
      form.method = "post";
      form.action = jobs;
      form.target = target;
      for (const [name, value] of Object.entries({
        action: "download",
        jobId,
      })) {
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = name;
        input.value = value;
        form.append(input);
      }
      document.body.append(form);
      try {
        form.submit();
        return { ok: true, value: undefined };
      } finally {
        form.remove();
      }
    },
  };
}
