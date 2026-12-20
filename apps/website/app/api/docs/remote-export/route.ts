import type { NextRequest } from "next/server";
import { handleDemo } from "../../../../lib/remote-demo/hosted";

export function POST(request: NextRequest) {
  return handleDemo(request, "export");
}
