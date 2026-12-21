import "server-only";

import { gatekeeperUrl } from "@/lib/auth/session";

export type DashboardMembership = {
  membership_id: number;
  client_id: string;
  client_no: string;
  name: string;
  role: "admin" | "operator" | "viewer";
};

export type DashboardAccess = {
  platformAdmin: boolean;
  memberships: DashboardMembership[];
  allowed: boolean;
};

export class DashboardAccessError extends Error {
  constructor(
    message: string,
    public readonly status: number = 503,
  ) {
    super(message);
    this.name = "DashboardAccessError";
  }
}

function hookRelayUrl(path: string): string {
  const base = process.env.HOOKRELAY_API_URL?.trim();
  if (!base) throw new DashboardAccessError("HookRelay URL is not configured.");
  return `${base.replace(/\/+$/, "")}${path}`;
}

export async function resolveDashboardAccess(
  accessToken: string,
): Promise<DashboardAccess> {
  const headers = {
    Accept: "application/json",
    Authorization: `Bearer ${accessToken}`,
  };

  // Establish the token's identity before trusting its permission response.
  let identityResponse: Response;
  try {
    identityResponse = await fetch(gatekeeperUrl("/api/auth/me"), {
      method: "GET",
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(7000),
    });
  } catch {
    throw new DashboardAccessError("Authentication service unavailable.");
  }

  if (identityResponse.status === 401) {
    throw new DashboardAccessError("Session expired. Please sign in again.", 401);
  }
  if (!identityResponse.ok) {
    throw new DashboardAccessError("Unable to verify authenticated identity.");
  }

  const identityData: unknown = await identityResponse.json().catch(() => null);
  if (
    !identityData ||
    typeof identityData !== "object" ||
    typeof (identityData as { id?: unknown }).id !== "string"
  ) {
    throw new DashboardAccessError("Unable to verify authenticated identity.");
  }
  const authenticatedUserId = (identityData as { id: string }).id;

  let platformAdmin = false;

  let permissionResponse: Response;
  try {
    permissionResponse = await fetch(
      gatekeeperUrl("/api/auth/authorize"),
      {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ permission: "hookrelay.platform_admin" }),
        cache: "no-store",
        signal: AbortSignal.timeout(7000),
      },
    );
  } catch {
    throw new DashboardAccessError("Authentication service unavailable.");
  }

  if (permissionResponse.status === 401) {
    throw new DashboardAccessError("Session expired. Please sign in again.", 401);
  }
  if (permissionResponse.status === 403) {
    platformAdmin = false;
  } else if (!permissionResponse.ok) {
    throw new DashboardAccessError("Authentication service unavailable.");
  } else {
    const permissionData: unknown = await permissionResponse.json().catch(() => null);
    if (!permissionData || typeof permissionData !== "object") {
      throw new DashboardAccessError("Authentication service unavailable.");
    }
    const grant = permissionData as {
      allowed?: unknown;
      permission?: unknown;
      user_id?: unknown;
    };

    if (
      grant.permission !== "hookrelay.platform_admin" ||
      grant.user_id !== authenticatedUserId ||
      grant.allowed !== true
    ) {
      throw new DashboardAccessError("Unable to verify platform-admin permission.");
    }
    platformAdmin = true;
  }

  let membershipResponse: Response;
  try {
    membershipResponse = await fetch(hookRelayUrl("/clients/me/"), {
      method: "GET",
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(7000),
    });
  } catch {
    throw new DashboardAccessError("HookRelay service unavailable.");
  }

  if (membershipResponse.status === 401) {
    throw new DashboardAccessError("Session expired. Please sign in again.", 401);
  }
  if (!membershipResponse.ok) {
    throw new DashboardAccessError("Unable to verify HookRelay access.");
  }

  const membershipData: unknown = await membershipResponse.json().catch(() => null);
  if (!Array.isArray(membershipData)) {
    throw new DashboardAccessError("Unable to verify HookRelay access.");
  }

  const memberships = membershipData.filter((item): item is DashboardMembership => {
    if (!item || typeof item !== "object") return false;
    const value = item as Partial<DashboardMembership>;
    return (
      typeof value.membership_id === "number" &&
      typeof value.client_id === "string" &&
      typeof value.client_no === "string" &&
      typeof value.name === "string" &&
      ["admin", "operator", "viewer"].includes(value.role ?? "")
    );
  });

  return {
    platformAdmin,
    memberships,
    allowed: platformAdmin || memberships.length > 0,
  };
}
