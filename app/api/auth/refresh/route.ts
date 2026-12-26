import { NextRequest, NextResponse } from "next/server";
import {
  REFRESH_COOKIE,
  clearTokenCookies,
  isSameOrigin,
  refreshFailureMessage,
  refreshFailureStatus,
  refreshTokens,
  setTokenCookies,
} from "@/lib/auth/session";

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }

  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;

  if (!refreshToken) {
    const response = NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
    clearTokenCookies(response);
    return response;
  }

  const result = await refreshTokens(refreshToken);

  if (!result.ok) {
    const status = refreshFailureStatus(result);
    const response = NextResponse.json(
      { error: refreshFailureMessage(result) },
      { status },
    );

    // Preserve cookies on refresh failures because another concurrent request
    // may already have rotated this token successfully.
    return response;
  }

  const response = NextResponse.json({ success: true });
  setTokenCookies(response, result.tokens);
  return response;
}
