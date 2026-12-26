import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import * as session from "../lib/auth/session";
import { POST } from "../app/api/auth/refresh/route";

const validTokens: session.GatekeeperTokens = {
  access_token: "rotated-access-token",
  refresh_token: "rotated-refresh-token",
  token_type: "Bearer",
  expires_in: 900,
  refresh_expires_in: 604800,
};

function makeRequest(cookie?: string) {
  const headers = new Headers({
    host: "localhost:3000",
    origin: "http://localhost:3000",
  });

  if (cookie) headers.set("cookie", cookie);

  return new NextRequest("http://localhost:3000/api/auth/refresh", {
    method: "POST",
    headers,
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /api/auth/refresh", () => {
  it("sets both rotated token cookies after a successful refresh", async () => {
    const refreshSpy = vi
      .spyOn(session, "refreshTokens")
      .mockResolvedValue({ ok: true, tokens: validTokens });

    const response = await POST(
      makeRequest(`${session.REFRESH_COOKIE}=old-refresh-token`),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(refreshSpy).toHaveBeenCalledWith("old-refresh-token");

    expect(response.cookies.get(session.ACCESS_COOKIE)?.value).toBe(
      validTokens.access_token,
    );
    expect(response.cookies.get(session.REFRESH_COOKIE)?.value).toBe(
      validTokens.refresh_token,
    );
    expect(response.cookies.get(session.ACCESS_COOKIE)?.httpOnly).toBe(true);
    expect(response.cookies.get(session.REFRESH_COOKIE)?.httpOnly).toBe(true);
  });

  it("preserves existing cookies when refresh fails", async () => {
    vi.spyOn(session, "refreshTokens").mockResolvedValue({
      ok: false,
      kind: "unavailable",
    });

    const response = await POST(
      makeRequest(
        `${session.ACCESS_COOKIE}=existing-access-token; ${session.REFRESH_COOKIE}=existing-refresh-token`,
      ),
    );

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: session.refreshFailureMessage({
        ok: false,
        kind: "unavailable",
      }),
    });

    // A failed refresh must not send cookie deletion or replacement headers.
    expect(response.cookies.getAll()).toEqual([]);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("returns 401 and clears token cookies when the refresh cookie is missing", async () => {
    const refreshSpy = vi.spyOn(session, "refreshTokens");

    const response = await POST(makeRequest());

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: "Authentication required.",
    });
    expect(refreshSpy).not.toHaveBeenCalled();

    expect(response.cookies.get(session.ACCESS_COOKIE)?.value).toBe("");
    expect(response.cookies.get(session.REFRESH_COOKIE)?.value).toBe("");
    expect(response.cookies.get(session.ACCESS_COOKIE)?.maxAge).toBe(0);
    expect(response.cookies.get(session.REFRESH_COOKIE)?.maxAge).toBe(0);
  });
});
