import type { NextRequest } from "next/server";
import { body } from "../../../../lib/remote-demo/body";
import { liveDemo } from "../../../../lib/remote-demo/live";

export async function POST(request: NextRequest) {
  const input = await body(request).catch(() => undefined);
  const result = liveDemo(input, Date.now());
  return Response.json(result, {
    status: result.ok ? 200 : 400,
    headers: { "Cache-Control": "no-store" },
  });
}
