import { NextRequest, NextResponse } from "next/server";
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  clearTokenCookies,
  isSameOrigin,
  refreshFailureMessage,
  refreshFailureStatus,
  refreshTokens,
  setTokenCookies,
  type GatekeeperTokens,
} from "@/lib/auth/session";

const BACKEND_URL = process.env.HOOKRELAY_API_URL;

function unauthorized(clear = false) {
  const response = NextResponse.json(
    { error: "Authentication required. Please sign in again." },
    { status: 401 },
  );

  if (clear) clearTokenCookies(response);
  return response;
}

function refreshFailure(result: Extract<Awaited<ReturnType<typeof refreshTokens>>, { ok: false }>) {
  const status = refreshFailureStatus(result);
  const response = NextResponse.json(
    { error: refreshFailureMessage(result) },
    { status },
  );
  return response;
}

async function sendToBackend(
  request: NextRequest,
  targetUrl: URL,
  accessToken: string,
  body: ArrayBuffer | undefined,
): Promise<Response> {
  const headers = new Headers();

  // Allowlist only necessary headers; never trust a browser-supplied bearer token.
  for (const name of ["accept", "content-type", "idempotency-key"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  const selectedClient = request.headers.get("x-hookrelay-client");
  if (
    selectedClient &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(selectedClient)
  ) {
    headers.set("X-HookRelay-Client", selectedClient);
  }

  headers.set("Authorization", `Bearer ${accessToken}`);

  return fetch(targetUrl, {
    method: request.method,
    headers,
    body,
    redirect: "manual",
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
}

async function proxyRequest(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  if (!BACKEND_URL) {
    return NextResponse.json({ error: "Backend service unavailable." }, { status: 503 });
  }

  if (!["GET", "HEAD", "OPTIONS"].includes(request.method) && !isSameOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }

  const accessToken = request.cookies.get(ACCESS_COOKIE)?.value;
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;

  if (!accessToken && !refreshToken) return unauthorized();

  let targetUrl: URL;

  try {
    const { path } = await context.params;

    if (
      !path.length ||
      path.some((segment) => !segment || segment === "." || segment === ".." ||
        segment.includes("/") || segment.includes("\\"))
    ) {
      return NextResponse.json({ error: "Invalid API path." }, { status: 400 });
    }

    const baseUrl = new URL(`${BACKEND_URL.replace(/\/+$/, "")}/`);
    targetUrl = new URL(`${path.join("/")}/`, baseUrl);
    targetUrl.search = request.nextUrl.search;

    if (targetUrl.origin !== baseUrl.origin || !targetUrl.pathname.startsWith(baseUrl.pathname)) {
      return NextResponse.json({ error: "Invalid API path." }, { status: 400 });
    }
  } catch {
    return NextResponse.json({ error: "Backend service unavailable." }, { status: 503 });
  }

  let token = accessToken;
  let rotatedTokens: GatekeeperTokens | null = null;

  if (!token && refreshToken) {
    const result = await refreshTokens(refreshToken);
    if (!result.ok) return refreshFailure(result);

    rotatedTokens = result.tokens;
    token = result.tokens.access_token;
  }

  try {
    // Read the body once so it can be replayed if the access token has expired.
    const body = !["GET", "HEAD"].includes(request.method)
      ? await request.arrayBuffer()
      : undefined;

    let upstream = await sendToBackend(request, targetUrl, token!, body);

    if (upstream.status === 401 && !rotatedTokens && refreshToken) {
      const result = await refreshTokens(refreshToken);
      if (!result.ok) return refreshFailure(result);

      rotatedTokens = result.tokens;
      upstream = await sendToBackend(
        request,
        targetUrl,
        result.tokens.access_token,
        body,
      );
    }

    const response = new NextResponse(
      upstream.status === 204 || upstream.status === 304 ? null : upstream.body,
      {
        status: upstream.status,
        headers: {
          "content-type": upstream.headers.get("content-type") ?? "application/json",
        },
      },
    );

    if (rotatedTokens) setTokenCookies(response, rotatedTokens);
    return response;
  } catch {
    return NextResponse.json({ error: "Backend service unavailable." }, { status: 502 });
  }
}

export {
  proxyRequest as GET,
  proxyRequest as HEAD,
  proxyRequest as POST,
  proxyRequest as PUT,
  proxyRequest as PATCH,
  proxyRequest as DELETE,
};
