import "server-only";

import { NextResponse } from "next/server";

export const ACCESS_COOKIE = "hookrelay_access_token";
export const REFRESH_COOKIE = "hookrelay_refresh_token";

export type GatekeeperTokens = {
  access_token: string;
  refresh_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_expires_in: number;
};

export function gatekeeperUrl(path: string): string {
  const base = process.env.GATEKEEPER_API_URL?.trim();

  if (!base) {
    throw new Error("Gatekeeper URL is not configured");
  }

  return `${base.replace(/\/+$/, "")}${path}`;
}

export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");

  if (!origin || !host) return false;

  try {
    const parsedOrigin = new URL(origin);
    if (!["http:", "https:"].includes(parsedOrigin.protocol)) return false;

    // Next.js may expose an internal request URL behind a proxy.
    // Validate against the incoming Host and externally forwarded scheme.
    const forwardedProto = request.headers
      .get("x-forwarded-proto")
      ?.split(",")[0]
      ?.trim()
      .toLowerCase();

    const requestProtocol = new URL(request.url).protocol;
    const expectedProtocol = forwardedProto
      ? `${forwardedProto}:`
      : requestProtocol;

    return (
      parsedOrigin.host.toLowerCase() === host.toLowerCase() &&
      parsedOrigin.protocol === expectedProtocol
    );
  } catch {
    return false;
  }
}

export function setTokenCookies(
  response: NextResponse,
  tokens: GatekeeperTokens,
): void {
  const secure = process.env.NODE_ENV === "production";

  response.cookies.set(ACCESS_COOKIE, tokens.access_token, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: Math.min(Math.max(tokens.expires_in, 1), 900),
  });

  response.cookies.set(REFRESH_COOKIE, tokens.refresh_token, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: Math.min(Math.max(tokens.refresh_expires_in, 1), 604800),
  });
}

export function clearTokenCookies(response: NextResponse): void {
  for (const name of [ACCESS_COOKIE, REFRESH_COOKIE]) {
    response.cookies.set(name, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
  }
}

export type RefreshResult =
  | { ok: true; tokens: GatekeeperTokens }
  | { ok: false; kind: "invalid" | "unavailable" | "bad_response" };

// In-flight requests are process-local; separate dashboard replicas are not coordinated.
const refreshesInFlight = new Map<string, Promise<RefreshResult>>();

async function performRefresh(refreshToken: string): Promise<RefreshResult> {
  let response: Response;

  try {
    response = await fetch(gatekeeperUrl("/api/auth/refresh"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ refresh_token: refreshToken }),
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    return { ok: false, kind: "unavailable" };
  }

  // Only an explicit authentication rejection proves this token is invalid.
  if (response.status === 401) {
    return { ok: false, kind: "invalid" };
  }

  if (!response.ok) {
    return {
      ok: false,
      kind: response.status >= 500 ? "unavailable" : "bad_response",
    };
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { ok: false, kind: "bad_response" };
  }

  if (!body || typeof body !== "object") {
    return { ok: false, kind: "bad_response" };
  }

  const value = body as Partial<GatekeeperTokens>;
  if (
    typeof value.access_token !== "string" ||
    !value.access_token ||
    typeof value.refresh_token !== "string" ||
    !value.refresh_token ||
    value.token_type !== "Bearer" ||
    typeof value.expires_in !== "number" ||
    !Number.isFinite(value.expires_in) ||
    value.expires_in <= 0 ||
    typeof value.refresh_expires_in !== "number" ||
    !Number.isFinite(value.refresh_expires_in) ||
    value.refresh_expires_in <= 0
  ) {
    return { ok: false, kind: "bad_response" };
  }

  return { ok: true, tokens: value as GatekeeperTokens };
}

export function refreshTokens(refreshToken: string): Promise<RefreshResult> {
  const existing = refreshesInFlight.get(refreshToken);
  if (existing) return existing;

  const pending = performRefresh(refreshToken).finally(() => {
    if (refreshesInFlight.get(refreshToken) === pending) {
      refreshesInFlight.delete(refreshToken);
    }
  });

  refreshesInFlight.set(refreshToken, pending);
  return pending;
}

export function refreshFailureStatus(result: Extract<RefreshResult, { ok: false }>): number {
  switch (result.kind) {
    case "invalid":
      return 401;
    case "bad_response":
      return 502;
    case "unavailable":
      return 503;
  }
}

export function refreshFailureMessage(
  result: Extract<RefreshResult, { ok: false }>,
): string {
  return result.kind === "invalid"
    ? "Session expired. Please sign in again."
    : result.kind === "bad_response"
      ? "Authentication service returned an invalid response."
      : "Authentication service unavailable. Please try again.";
}
