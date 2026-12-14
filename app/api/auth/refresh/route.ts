import { NextRequest, NextResponse } from "next/server";
import {
  REFRESH_COOKIE,
  clearTokenCookies,
  isSameOrigin,
  refreshTokens,
  setTokenCookies,
} from "@/lib/auth/session";


export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }

  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;

  if (!refreshToken) {
    const response = NextResponse.json({ error: "Authentication required." }, { status: 401 });
    clearTokenCookies(response);
    return response;
  }

  const tokens = await refreshTokens(refreshToken);

  if (!tokens) {
    const response = NextResponse.json({ error: "Session expired. Please sign in again." }, { status: 401 });
    clearTokenCookies(response);
    return response;
  }

  const response = NextResponse.json({ success: true });
  setTokenCookies(response, tokens);
  return response;
}
