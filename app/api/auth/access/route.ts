import { NextRequest, NextResponse } from "next/server";
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  clearTokenCookies,
  refreshFailureMessage,
  refreshFailureStatus,
  refreshTokens,
  setTokenCookies,
  type GatekeeperTokens,
} from "@/lib/auth/session";
import {
  DashboardAccessError,
  resolveDashboardAccess,
} from "@/lib/auth/access";

function refreshAccessError(
  result: Extract<Awaited<ReturnType<typeof refreshTokens>>, { ok: false }>,
): DashboardAccessError {
  return new DashboardAccessError(
    refreshFailureMessage(result),
    refreshFailureStatus(result),
  );
}

export async function GET(request: NextRequest) {
  const accessToken = request.cookies.get(ACCESS_COOKIE)?.value;
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;

  if (!accessToken && !refreshToken) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  let token = accessToken;
  let rotatedTokens: GatekeeperTokens | null = null;

  try {
    if (!token && refreshToken) {
      const result = await refreshTokens(refreshToken);
      if (!result.ok) {
        if (result.kind === "invalid") {
          return NextResponse.json(
            { error: refreshFailureMessage(result) },
            { status: refreshFailureStatus(result) },
          );
        }
        throw refreshAccessError(result);
      }

      rotatedTokens = result.tokens;
      token = result.tokens.access_token;
    }

    let access;
    try {
      access = await resolveDashboardAccess(token!);
    } catch (error) {
      if (
        !(error instanceof DashboardAccessError) ||
        error.status !== 401 ||
        !refreshToken ||
        rotatedTokens
      ) {
        throw error;
      }

      const result = await refreshTokens(refreshToken);
      if (!result.ok) {
        if (result.kind === "invalid") {
          return NextResponse.json(
            { error: refreshFailureMessage(result) },
            { status: refreshFailureStatus(result) },
          );
        }
        throw refreshAccessError(result);
      }

      rotatedTokens = result.tokens;
      token = result.tokens.access_token;
      access = await resolveDashboardAccess(token);
    }

    if (!access.allowed) {
      const denied = NextResponse.json(
        { error: "Your account does not have permission to access the HookRelay dashboard." },
        { status: 403 },
      );
      clearTokenCookies(denied);
      return denied;
    }

    const response = NextResponse.json(access);
    if (rotatedTokens) setTokenCookies(response, rotatedTokens);
    return response;
  } catch (error) {
    const status =
      error instanceof DashboardAccessError ? error.status : 503;
    const message =
      error instanceof DashboardAccessError
        ? error.message
        : "Unable to verify dashboard access.";

    const response = NextResponse.json({ error: message }, { status });

    // Do not clear session cookies for 5xx, network errors, or malformed
    // upstream responses. Clear only when authentication was rejected or
    // dashboard access was explicitly denied.
    if (status === 401 || status === 403) clearTokenCookies(response);
    if (rotatedTokens && status !== 401 && status !== 403) {
      setTokenCookies(response, rotatedTokens);
    }
    return response;
  }
}
