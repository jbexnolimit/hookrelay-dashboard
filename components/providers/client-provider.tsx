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
import { usePathname } from "next/navigation";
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
  reloadMemberships: () => Promise<void>;
};

const ClientContext = createContext<ClientContextValue | null>(null);

export function ClientProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const selectedClientIdRef = useRef<string | null>(null);
  const hasLoadedRef = useRef(false);
  const [memberships, setMemberships] = useState<ClientMembership[]>([]);
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reloadMemberships = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.get<ClientMembership[]>("/clients/me/");
      const available = response.data;
      setMemberships(available);

      const storedId = window.localStorage.getItem(STORAGE_KEY);
      const restored = available.find((item) => item.client_id === storedId);
      const nextId =
        restored?.client_id ??
        (available.length === 1 ? available[0].client_id : null);

      if (selectedClientIdRef.current !== nextId) queryClient.clear();
      selectedClientIdRef.current = nextId;
      setSelectedClientId(nextId);

      if (nextId) window.localStorage.setItem(STORAGE_KEY, nextId);
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      if (selectedClientIdRef.current !== null) queryClient.clear();
      selectedClientIdRef.current = null;
      setMemberships([]);
      setSelectedClientId(null);
      window.localStorage.removeItem(STORAGE_KEY);
      setError("Unable to load your client memberships. Please retry.");
    } finally {
      setLoading(false);
    }
  }, [queryClient]);

  useEffect(() => {
    if (pathname === "/login") {
      // Clear external tenant-scoped state across the authentication boundary.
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
    if (!membership || clientId === selectedClientId) return;

    // Clear tenant-scoped cached data before displaying the new workspace.
    queryClient.clear();
    selectedClientIdRef.current = clientId;
    window.localStorage.setItem(STORAGE_KEY, clientId);
    setSelectedClientId(clientId);
  }, [memberships, queryClient, selectedClientId]);

  const selectedMembership =
    memberships.find((item) => item.client_id === selectedClientId) ?? null;

  const value = useMemo<ClientContextValue>(() => ({
    memberships,
    selectedClientId,
    selectedMembership,
    loading,
    error,
    selectClient,
    reloadMemberships,
  }), [
    memberships,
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
