import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import * as access from "../lib/auth/access";
import * as session from "../lib/auth/session";
import { POST } from "../app/api/auth/login/route";

const validTokens: session.GatekeeperTokens = {
  access_token: "valid-access-token",
  refresh_token: "valid-refresh-token",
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

function makeRequest() {
  return new NextRequest("http://localhost:3000/api/auth/login", {
    method: "POST",
    headers: {
      host: "localhost:3000",
      origin: "http://localhost:3000",
      "content-type": "application/json",
    },
    body: JSON.stringify({ email: "test@example.com", password: "valid-password" }),
  });
}

function upstreamResponse(payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("parseGatekeeperTokens", () => {
  it.each([
    ["infinite access expiry", { ...validTokens, expires_in: Infinity }],
    ["NaN access expiry", { ...validTokens, expires_in: NaN }],
    ["infinite refresh expiry", { ...validTokens, refresh_expires_in: Infinity }],
    ["NaN refresh expiry", { ...validTokens, refresh_expires_in: NaN }],
  ] as Array<[string, unknown]>)("rejects %s", (_label, payload) => {
    expect(session.parseGatekeeperTokens(payload)).toBeNull();
  });

  it.each([
    null,
    undefined,
    [],
    "not-an-object",
    { ...validTokens, access_token: "   " },
    { ...validTokens, refresh_token: "" },
    { ...validTokens, expires_in: null },
    { ...validTokens, refresh_expires_in: -1 },
  ])("rejects malformed token payloads", (payload) => {
    expect(session.parseGatekeeperTokens(payload)).toBeNull();
  });

  it("returns validated tokens unchanged", () => {
    expect(session.parseGatekeeperTokens(validTokens)).toEqual(validTokens);
  });
});

describe("POST /api/auth/login", () => {
  it("sets secure HttpOnly session cookies after validating access", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(upstreamResponse(validTokens));
    const resolveSpy = vi
      .spyOn(access, "resolveDashboardAccess")
      .mockResolvedValue(allowedAccess);

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(resolveSpy).toHaveBeenCalledOnce();
    expect(resolveSpy).toHaveBeenCalledWith(validTokens.access_token);
    expect(response.cookies.get(session.ACCESS_COOKIE)?.value).toBe(validTokens.access_token);
    expect(response.cookies.get(session.ACCESS_COOKIE)?.httpOnly).toBe(true);
    expect(response.cookies.get(session.REFRESH_COOKIE)?.value).toBe(validTokens.refresh_token);
    expect(response.cookies.get(session.REFRESH_COOKIE)?.httpOnly).toBe(true);
  });

  it.each([
    ["empty access token", { ...validTokens, access_token: "" }],
    ["whitespace access token", { ...validTokens, access_token: "   " }],
    ["empty refresh token", { ...validTokens, refresh_token: "" }],
    ["whitespace refresh token", { ...validTokens, refresh_token: " \t " }],
    ["wrong token type", { ...validTokens, token_type: "Basic" }],
    ["zero access expiry", { ...validTokens, expires_in: 0 }],
    ["negative access expiry", { ...validTokens, expires_in: -1 }],
    ["non-finite access expiry", { ...validTokens, expires_in: Infinity }],
    ["zero refresh expiry", { ...validTokens, refresh_expires_in: 0 }],
    ["negative refresh expiry", { ...validTokens, refresh_expires_in: -1 }],
    ["non-finite refresh expiry", { ...validTokens, refresh_expires_in: NaN }],
  ] as Array<[string, unknown]>)(
    "rejects invalid upstream tokens (%s) without setting cookies",
    async (_label, payload) => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(upstreamResponse(payload));
      const resolveSpy = vi.spyOn(access, "resolveDashboardAccess");

      const response = await POST(makeRequest());

      expect(response.status).toBe(502);
      expect(response.cookies.getAll()).toEqual([]);
      expect(response.headers.get("set-cookie")).toBeNull();
      expect(resolveSpy).not.toHaveBeenCalled();
    },
  );

  it("rejects malformed upstream JSON without setting cookies", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("{invalid-json", {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const resolveSpy = vi.spyOn(access, "resolveDashboardAccess");

    const response = await POST(makeRequest());

    expect(response.status).toBe(502);
    expect(response.cookies.getAll()).toEqual([]);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(resolveSpy).not.toHaveBeenCalled();
  });
});
