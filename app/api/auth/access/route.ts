import { NextRequest, NextResponse } from "next/server";
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  clearTokenCookies,
  refreshTokens,
  setTokenCookies,
  type GatekeeperTokens,
} from "@/lib/auth/session";
import {
  DashboardAccessError,
  resolveDashboardAccess,
} from "@/lib/auth/access";

export async function GET(request: NextRequest) {
  const accessToken = request.cookies.get(ACCESS_COOKIE)?.value;
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;

  if (!accessToken && !refreshToken) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  let token = accessToken;
  let rotatedTokens: GatekeeperTokens | null = null;

  try {
    if (!token && refreshToken) {
      rotatedTokens = await refreshTokens(refreshToken);
      token = rotatedTokens?.access_token;
      if (!token) {
        const response = NextResponse.json(
          { error: "Session expired. Please sign in again." },
          { status: 401 },
        );
        clearTokenCookies(response);
        return response;
      }
    }

    let access;
    try {
      access = await resolveDashboardAccess(token!);
    } catch (error) {
      if (!(error instanceof DashboardAccessError) ||
          error.status !== 401 || !refreshToken || rotatedTokens) {
        throw error;
      }

      rotatedTokens = await refreshTokens(refreshToken);
      if (!rotatedTokens) throw error;
      token = rotatedTokens.access_token;
      access = await resolveDashboardAccess(token);
    }

    const response = NextResponse.json(access);
    if (rotatedTokens) setTokenCookies(response, rotatedTokens);
    if (!access.allowed) {
      const denied = NextResponse.json(
        { error: "Your account does not have permission to access the HookRelay dashboard." },
        { status: 403 },
      );
      clearTokenCookies(denied);
      return denied;
    }
    return response;
  } catch (error) {
    const status =
      error instanceof DashboardAccessError ? error.status : 503;
    const message =
      error instanceof DashboardAccessError
        ? error.message
        : "Unable to verify dashboard access.";

    const response = NextResponse.json({ error: message }, { status });
    if (status === 401 || status === 403) clearTokenCookies(response);
    if (rotatedTokens && status !== 401 && status !== 403) {
      setTokenCookies(response, rotatedTokens);
    }
    return response;
  }
}
