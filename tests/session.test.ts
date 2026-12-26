import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  refreshFailureMessage,
  refreshFailureStatus,
  refreshTokens,
  type GatekeeperTokens,
} from "../lib/auth/session";

const validTokens: GatekeeperTokens = {
  access_token: "test-access-token",
  refresh_token: "test-replacement-refresh-token",
  token_type: "Bearer",
  expires_in: 900,
  refresh_expires_in: 604800,
};

describe("session refresh", () => {
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

  beforeEach(() => {
    fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns replacement tokens after a successful refresh", async () => {
    fetchMock.mockResolvedValue(Response.json(validTokens));

    await expect(refreshTokens("refresh-success")).resolves.toEqual({
      ok: true,
      tokens: validTokens,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("classifies HTTP 401 as an invalid refresh token", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ error: "invalid_token" }, { status: 401 }),
    );

    const result = await refreshTokens("refresh-invalid");

    expect(result).toEqual({ ok: false, kind: "invalid" });
    if (!result.ok) {
      expect(refreshFailureStatus(result)).toBe(401);
      expect(refreshFailureMessage(result)).toMatch(/session expired/i);
    }
  });

  it("classifies server errors as authentication-service unavailable", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ error: "unavailable" }, { status: 503 }),
    );

    const result = await refreshTokens("refresh-server-error");

    expect(result).toEqual({ ok: false, kind: "unavailable" });
    if (!result.ok) {
      expect(refreshFailureStatus(result)).toBe(503);
    }
  });

  it("classifies network failures as unavailable", async () => {
    fetchMock.mockRejectedValue(new Error("connection refused"));

    await expect(refreshTokens("refresh-network-error")).resolves.toEqual({
      ok: false,
      kind: "unavailable",
    });
  });

  it("classifies malformed JSON as a bad response", async () => {
    fetchMock.mockResolvedValue(
      new Response("{invalid-json", {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const result = await refreshTokens("refresh-malformed-json");

    expect(result).toEqual({ ok: false, kind: "bad_response" });
    if (!result.ok) {
      expect(refreshFailureStatus(result)).toBe(502);
    }
  });

  it("rejects incomplete or invalid token payloads", async () => {
    fetchMock.mockResolvedValue(
      Response.json({
        ...validTokens,
        access_token: "",
      }),
    );

    await expect(refreshTokens("refresh-invalid-payload")).resolves.toEqual({
      ok: false,
      kind: "bad_response",
    });
  });

  it("coalesces overlapping requests and allows a later retry", async () => {
    let resolveResponse!: (response: Response) => void;

    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveResponse = resolve;
        }),
    );

    const first = refreshTokens("refresh-concurrent");
    const second = refreshTokens("refresh-concurrent");

    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveResponse(Response.json(validTokens));

    const [firstResult, secondResult] = await Promise.all([first, second]);

    expect(firstResult).toEqual({ ok: true, tokens: validTokens });
    expect(secondResult).toEqual({ ok: true, tokens: validTokens });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValue(Response.json(validTokens));

    await expect(refreshTokens("refresh-concurrent")).resolves.toEqual({
      ok: true,
      tokens: validTokens,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
