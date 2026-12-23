"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { api } from "@/lib/api/client";

const STORAGE_KEY = "hookrelay.selectedClientId";

export type ClientMembership = {
  membership_id: number;
  client_id: string;
  client_no: string;
  name: string;
  role: "admin" | "operator" | "viewer";
};

type ClientContextValue = {
  memberships: ClientMembership[];
  selectedClientId: string | null;
  selectedMembership: ClientMembership | null;
  loading: boolean;
  error: string | null;
  selectClient: (clientId: string) => void;
  platformAdmin: boolean;
  reloadMemberships: () => Promise<void>;
};

const ClientContext = createContext<ClientContextValue | null>(null);

export function ClientProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const router = useRouter();
  const selectedClientIdRef = useRef<string | null>(null);
  const hasLoadedRef = useRef(false);
  const [memberships, setMemberships] = useState<ClientMembership[]>([]);
  const [platformAdmin, setPlatformAdmin] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reloadMemberships = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const accessResponse = await fetch("/api/auth/access", {
        method: "GET",
        cache: "no-store",
      });

      if (accessResponse.status === 401 || accessResponse.status === 403) {
        router.replace("/login");
        throw new Error("Your account is not authorized to access the dashboard.");
      }
      if (!accessResponse.ok) {
        throw new Error("Unable to verify dashboard access. Please retry.");
      }

      const access = await accessResponse.json() as {
        platformAdmin: boolean;
        allowed: boolean;
        memberships: ClientMembership[];
      };

      if (!access.allowed || !Array.isArray(access.memberships)) {
        router.replace("/login");
        throw new Error("Your account is not authorized to access the dashboard.");
      }

      setPlatformAdmin(access.platformAdmin);

      // Preserve the user's own workspace before adding platform-wide clients.
      const ownDefaultClientId =
        access.memberships.find((item) => item.client_no === "legacy-default")?.client_id ??
        access.memberships.find((item) => item.role === "admin")?.client_id ??
        access.memberships[0]?.client_id ??
        null;

      let available = access.memberships;
      if (access.platformAdmin) {
        const response = await api.get<Array<{
          id: string;
          client_no: string;
          name: string;
        }>>("/platform/clients/");

        available = response.data.map((client) => ({
          membership_id: 0,
          client_id: client.id,
          client_no: client.client_no,
          name: client.name,
          role: "admin",
        }));
      }

      setMemberships(available);

      const storedId = window.localStorage.getItem(STORAGE_KEY);
      const restored = available.find((item) => item.client_id === storedId);
      const defaultWorkspaceId = access.platformAdmin
        ? ownDefaultClientId ?? available[0]?.client_id ?? null
        : available.find((item) => item.role === "admin")?.client_id ??
          (available.length === 1 ? available[0].client_id : null);

      const nextId = restored?.client_id ?? defaultWorkspaceId;

      if (selectedClientIdRef.current !== nextId) queryClient.clear();
      selectedClientIdRef.current = nextId;
      setSelectedClientId(nextId);

      if (nextId) window.localStorage.setItem(STORAGE_KEY, nextId);
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      if (selectedClientIdRef.current !== null) queryClient.clear();
      selectedClientIdRef.current = null;
      setMemberships([]);
      setPlatformAdmin(false);
      setSelectedClientId(null);
      window.localStorage.removeItem(STORAGE_KEY);
      setError("Unable to load your client memberships. Please retry.");
    } finally {
      setLoading(false);
    }
  }, [queryClient, router]);

  useEffect(() => {
    if (pathname === "/login") {
      // Clear tenant-scoped state across the authentication boundary.
      queryClient.clear();
      selectedClientIdRef.current = null;
      window.localStorage.removeItem(STORAGE_KEY);
      hasLoadedRef.current = false;
      return;
    }

    if (hasLoadedRef.current) return;
    hasLoadedRef.current = true;
    void reloadMemberships();
  }, [pathname, queryClient, reloadMemberships]);

  const selectClient = useCallback((clientId: string) => {
    const membership = memberships.find((item) => item.client_id === clientId);
    if (!platformAdmin || !membership || clientId === selectedClientId) return;

    // Clear tenant-scoped cached data before displaying the new workspace.
    queryClient.clear();
    selectedClientIdRef.current = clientId;
    window.localStorage.setItem(STORAGE_KEY, clientId);
    setSelectedClientId(clientId);
  }, [memberships, platformAdmin, queryClient, selectedClientId]);

  const selectedMembership =
    memberships.find((item) => item.client_id === selectedClientId) ?? null;

  const value = useMemo<ClientContextValue>(() => ({
    memberships,
    platformAdmin,
    selectedClientId,
    selectedMembership,
    loading,
    error,
    selectClient,
    reloadMemberships,
  }), [
    memberships,
    platformAdmin,
    selectedClientId,
    selectedMembership,
    loading,
    error,
    selectClient,
    reloadMemberships,
  ]);

  return <ClientContext.Provider value={value}>{children}</ClientContext.Provider>;
}

export function useClientContext() {
  const context = useContext(ClientContext);
  if (!context) {
    throw new Error("useClientContext must be used within ClientProvider.");
  }
  return context;
}


/**
 * Remount the provider when crossing the login boundary so stale workspace
 * state cannot enable dashboard queries before access is reinitialized.
 */
export function ClientProviderBoundary({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const boundaryKey = pathname === "/login" ? "login" : "authenticated";

  return (
    <ClientProvider key={boundaryKey}>
      {children}
    </ClientProvider>
  );
}
