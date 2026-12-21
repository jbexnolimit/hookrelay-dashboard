import { NextRequest, NextResponse } from "next/server";
import { DashboardAccessError, resolveDashboardAccess } from "@/lib/auth/access";
import {
  gatekeeperUrl,
  isSameOrigin,
  setTokenCookies,
  type GatekeeperTokens,
} from "@/lib/auth/session";


export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid login request." }, { status: 400 });
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid login request." }, { status: 400 });
  }

  const { email, password } = body as Record<string, unknown>;

  if (
    typeof email !== "string" ||
    typeof password !== "string" ||
    email.length > 320 ||
    password.length < 1 ||
    password.length > 128
  ) {
    return NextResponse.json({ error: "Invalid email or password." }, { status: 400 });
  }

  try {
    const upstream = await fetch(gatekeeperUrl("/api/auth/login"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ email, password }),
      cache: "no-store",
      signal: AbortSignal.timeout(7000),
    });

    if (!upstream.ok) {
      const status =
        upstream.status === 429
          ? 429
          : upstream.status >= 500
            ? 503
            : upstream.status === 401 || upstream.status === 403
              ? 401
              : 502;

      return NextResponse.json(
        {
          error:
            status === 503
              ? "Authentication service unavailable."
              : status === 502
                ? "Unable to sign in right now."
                : "Unable to sign in with those credentials.",
        },
        { status },
      );
    }

    const data: unknown = await upstream.json();
    if (!data || typeof data !== "object") {
      return NextResponse.json({ error: "Authentication service unavailable." }, { status: 502 });
    }

    const tokens = data as Partial<GatekeeperTokens>;

    if (
      typeof tokens.access_token !== "string" ||
      typeof tokens.refresh_token !== "string" ||
      tokens.token_type !== "Bearer" ||
      typeof tokens.expires_in !== "number" ||
      typeof tokens.refresh_expires_in !== "number"
    ) {
      return NextResponse.json({ error: "Authentication service unavailable." }, { status: 502 });
    }

    let access;
    try {
      access = await resolveDashboardAccess(tokens.access_token);
    } catch (error) {
      const status = error instanceof DashboardAccessError ? error.status : 503;
      const message =
        error instanceof DashboardAccessError
          ? error.message
          : "Unable to verify dashboard access.";
      return NextResponse.json({ error: message }, { status });
    }

    if (!access.allowed) {
      return NextResponse.json(
        { error: "Your account does not have permission to access the HookRelay dashboard." },
        { status: 403 },
      );
    }

    const response = NextResponse.json({ success: true });
    setTokenCookies(response, tokens as GatekeeperTokens);
    return response;
  } catch {
    return NextResponse.json(
      { error: "Authentication service unavailable." },
      { status: 503 },
    );
  }
}
