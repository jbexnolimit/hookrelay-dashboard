import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import * as session from "../lib/auth/session";

const validTokens: session.GatekeeperTokens = {
  access_token: "refreshed-access-token",
  refresh_token: "refreshed-refresh-token",
  token_type: "Bearer",
  expires_in: 900,
  refresh_expires_in: 604800,
};

const originalBackendUrl = process.env.HOOKRELAY_API_URL;

function makeRequest(cookie: string) {
  return new NextRequest(
    "http://localhost:3000/api/backend/clients/me/?page=2",
    {
      headers: {
        host: "localhost:3000",
        cookie,
        accept: "application/json",
      },
    },
  );
}

beforeEach(() => {
  process.env.HOOKRELAY_API_URL = "http://127.0.0.1:18001";
});

afterEach(() => {
  vi.restoreAllMocks();
  if (originalBackendUrl === undefined) {
    delete process.env.HOOKRELAY_API_URL;
  } else {
    process.env.HOOKRELAY_API_URL = originalBackendUrl;
  }
});

describe("GET /api/backend/[...path]", () => {
  it("refreshes and retries once after an upstream 401", async () => {
    vi.resetModules();
    const freshSession = await import("../lib/auth/session");
    vi.spyOn(freshSession, "refreshTokens").mockResolvedValue({
      ok: true,
      tokens: validTokens,
    });

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "expired" }), {
          status: 401,
          headers: { "content-type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ results: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );

    // Import the route after resetting modules and mocking its session module.
    const { GET } = await import("../app/api/backend/[...path]/route");

    const response = await GET(
      makeRequest(
        `${session.ACCESS_COOKIE}=expired-access; ${session.REFRESH_COOKIE}=old-refresh`,
      ),
      { params: Promise.resolve({ path: ["clients", "me"] }) },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ results: [] });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(
      new Headers(fetchSpy.mock.calls[0][1]?.headers).get("authorization"),
    ).toBe("Bearer expired-access");
    expect(
      new Headers(fetchSpy.mock.calls[1][1]?.headers).get("authorization"),
    ).toBe(`Bearer ${validTokens.access_token}`);
    expect(String(fetchSpy.mock.calls[0][0])).toBe(
      "http://127.0.0.1:18001/clients/me/?page=2",
    );
    expect(response.cookies.get(session.ACCESS_COOKIE)?.value).toBe(
      validTokens.access_token,
    );
    expect(response.cookies.get(session.REFRESH_COOKIE)?.value).toBe(
      validTokens.refresh_token,
    );
  });

  it("refreshes before the upstream call when the access cookie is missing", async () => {
    vi.resetModules();
    const freshSession = await import("../lib/auth/session");
    const refreshSpy = vi
      .spyOn(freshSession, "refreshTokens")
      .mockResolvedValue({ ok: true, tokens: validTokens });

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const { GET } = await import("../app/api/backend/[...path]/route");

    const response = await GET(
      makeRequest(`${session.REFRESH_COOKIE}=old-refresh`),
      { params: Promise.resolve({ path: ["health"] }) },
    );

    expect(response.status).toBe(200);
    expect(refreshSpy).toHaveBeenCalledWith("old-refresh");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(
      new Headers(fetchSpy.mock.calls[0][1]?.headers).get("authorization"),
    ).toBe(`Bearer ${validTokens.access_token}`);
    expect(response.cookies.get(session.ACCESS_COOKIE)?.value).toBe(
      validTokens.access_token,
    );
  });

  it("preserves cookies and returns a classified error when refresh fails", async () => {
    vi.resetModules();
    const freshSession = await import("../lib/auth/session");
    vi.spyOn(freshSession, "refreshTokens").mockResolvedValue({
      ok: false,
      kind: "unavailable",
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "expired" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      }),
    );
    const { GET } = await import("../app/api/backend/[...path]/route");

    const response = await GET(
      makeRequest(
        `${session.ACCESS_COOKIE}=expired-access; ${session.REFRESH_COOKIE}=old-refresh`,
      ),
      { params: Promise.resolve({ path: ["clients", "me"] }) },
    );

    const responseBody = await response.json();
    expect(response.status).toBe(503);
    expect(responseBody).toEqual({
      error: session.refreshFailureMessage({
        ok: false,
        kind: "unavailable",
      }),
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(response.cookies.getAll()).toEqual([]);
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});
