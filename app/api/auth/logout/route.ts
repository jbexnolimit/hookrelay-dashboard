import { NextRequest, NextResponse } from "next/server";
import {
  REFRESH_COOKIE,
  clearTokenCookies,
  gatekeeperUrl,
  isSameOrigin,
} from "@/lib/auth/session";


export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }

  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;

  if (refreshToken) {
    try {
      await fetch(gatekeeperUrl("/api/auth/logout"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      // Clear the local session even if Gatekeeper cannot be reached.
    }
  }

  const response = new NextResponse(null, { status: 204 });
  clearTokenCookies(response);
  return response;
}
