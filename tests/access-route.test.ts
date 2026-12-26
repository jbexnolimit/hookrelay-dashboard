import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import * as session from "../lib/auth/session";
import * as access from "../lib/auth/access";
import { GET } from "../app/api/auth/access/route";

const validTokens: session.GatekeeperTokens = {
  access_token: "refreshed-access-token",
  refresh_token: "refreshed-refresh-token",
  token_type: "Bearer",
  expires_in: 900,
  refresh_expires_in: 604800,
};

const allowedAccess: access.DashboardAccess = {
  platformAdmin: false,
  memberships: [
    {
      membership_id: 1,
      client_id: "client-1",
      client_no: "C001",
      name: "Test Client",
      role: "admin",
    },
  ],
  allowed: true,
};

function makeRequest(cookie: string) {
  return new NextRequest("http://localhost:3000/api/auth/access", {
    headers: {
      host: "localhost:3000",
      cookie,
    },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/auth/access", () => {
  it("refreshes an expired access token and retries access resolution", async () => {
    vi.spyOn(session, "refreshTokens").mockResolvedValue({
      ok: true,
      tokens: validTokens,
    });

    const resolveSpy = vi
      .spyOn(access, "resolveDashboardAccess")
      .mockRejectedValueOnce(
        new access.DashboardAccessError("Session expired.", 401),
      )
      .mockResolvedValueOnce(allowedAccess);

    const response = await GET(
      makeRequest(
        `${session.ACCESS_COOKIE}=expired-access; ${session.REFRESH_COOKIE}=old-refresh`,
      ),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(allowedAccess);
    expect(resolveSpy).toHaveBeenCalledTimes(2);
    expect(resolveSpy).toHaveBeenNthCalledWith(1, "expired-access");
    expect(resolveSpy).toHaveBeenNthCalledWith(
      2,
      validTokens.access_token,
    );
    expect(response.cookies.get(session.ACCESS_COOKIE)?.value).toBe(
      validTokens.access_token,
    );
    expect(response.cookies.get(session.REFRESH_COOKIE)?.value).toBe(
      validTokens.refresh_token,
    );
  });

  it("preserves cookies when refresh is temporarily unavailable", async () => {
    vi.spyOn(session, "refreshTokens").mockResolvedValue({
      ok: false,
      kind: "unavailable",
    });

    const response = await GET(
      makeRequest(
        `${session.REFRESH_COOKIE}=existing-refresh`,
      ),
    );

    expect(response.status).toBe(503);
    expect(response.cookies.getAll()).toEqual([]);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("preserves cookies when access verification encounters a service error", async () => {
    vi.spyOn(access, "resolveDashboardAccess").mockRejectedValue(
      new access.DashboardAccessError(
        "Authentication service unavailable.",
        503,
      ),
    );

    const response = await GET(
      makeRequest(
        `${session.ACCESS_COOKIE}=existing-access; ${session.REFRESH_COOKIE}=existing-refresh`,
      ),
    );

    expect(response.status).toBe(503);
    expect(response.cookies.getAll()).toEqual([]);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("returns 401 when both token cookies are missing", async () => {
    const refreshSpy = vi.spyOn(session, "refreshTokens");
    const resolveSpy = vi.spyOn(access, "resolveDashboardAccess");

    const response = await GET(makeRequest(""));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: "Authentication required.",
    });
    expect(refreshSpy).not.toHaveBeenCalled();
    expect(resolveSpy).not.toHaveBeenCalled();
    expect(response.cookies.getAll()).toEqual([]);
  });
});
