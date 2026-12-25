import type { NextRequest } from "next/server";

// Read the stream with an actual byte limit, including chunked requests.
export async function body(
  request: NextRequest,
): Promise<Record<string, unknown> | undefined> {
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
