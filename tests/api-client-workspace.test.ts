import type { AxiosAdapter } from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../lib/api/client";
import { getDeliveries } from "../lib/api/deliveries";

const workspaceA = "11111111-1111-4111-8111-111111111111";
const workspaceB = "22222222-2222-4222-8222-222222222222";
const originalAdapter = api.defaults.adapter;

afterEach(() => {
  api.defaults.adapter = originalAdapter;
  vi.unstubAllGlobals();
});

describe("workspace-scoped API requests", () => {
  it("prefers the explicit workspace ID over localStorage", async () => {
    vi.stubGlobal("window", {
      localStorage: { getItem: vi.fn(() => workspaceB) },
    });

    let receivedClientId: unknown;
    const adapter: AxiosAdapter = async (config) => {
      receivedClientId = config.headers.get("X-HookRelay-Client");
      return {
        data: [],
        status: 200,
        statusText: "OK",
        headers: {},
        config,
      };
    };
    api.defaults.adapter = adapter;

    await expect(getDeliveries(workspaceA)).resolves.toEqual([]);

    expect(receivedClientId).toBe(workspaceA);
  });

  it("falls back to localStorage when no workspace ID is passed", async () => {
    vi.stubGlobal("window", {
      localStorage: { getItem: vi.fn(() => workspaceB) },
    });

    let receivedClientId: unknown;
    const adapter: AxiosAdapter = async (config) => {
      receivedClientId = config.headers.get("X-HookRelay-Client");
      return {
        data: [],
        status: 200,
        statusText: "OK",
        headers: {},
        config,
      };
    };
    api.defaults.adapter = adapter;

    await expect(getDeliveries()).resolves.toEqual([]);

    expect(receivedClientId).toBe(workspaceB);
  });
});
