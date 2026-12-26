"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import axios from "axios";
import {
  AlertCircle,
  KeyRound,
  Users,
  LoaderCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  Building2,
} from "lucide-react";

import { DashboardSidebar } from "@/components/dashboard/dashboard-navigation";
import { DashboardHeader } from "@/components/dashboard/dashboard-header";
import { DashboardContent } from "@/components/dashboard/dashboard-content";
import { useClientContext } from "@/components/providers/client-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { api } from "@/lib/api/client";
import { PlatformHealthPanel } from "@/components/platform/platform-health-panel";

type Client = {
  id: string;
  client_no: string;
  name: string;
  email: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

const fieldClass =
  "flex h-9 w-full rounded-xl border border-border/70 bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

function errorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const data = error.response?.data;

    if (status === 401) return "Your session is no longer valid. Sign in again.";

    if (data && typeof data === "object") {
      const detail = (data as Record<string, unknown>).detail;
      if (status === 403 && typeof detail === "string" && detail.trim()) {
        return detail;
      }
    }

    if (status === 403) {
      return "Platform Super Admin permission is required for this operation.";
    }

    if (data && typeof data === "object") {
      const messages = Object.entries(data as Record<string, unknown>)
        .map(([key, value]) => {
          const message = Array.isArray(value)
            ? value.join(", ")
            : typeof value === "string"
              ? value
              : "";
          return message ? `${key}: ${message}` : "";
        })
        .filter(Boolean);

      if (messages.length) return messages.join(" · ");
    }

    if (!error.response) {
      return "Cannot reach HookRelay. Check that the dashboard and backend are running.";
    }
  }

  return error instanceof Error ? error.message : "The request failed.";
}

function Status({ active }: { active: boolean }) {
  return (
    <Badge variant="outline" className={active ? "text-emerald-600" : "text-muted-foreground"}>
      {active ? "Active" : "Inactive"}
    </Badge>
  );
}

export function PlatformAdminPage({ embedded = false }: { embedded?: boolean }) {
  const router = useRouter();
  const { platformAdmin, loading: accessLoading, selectedClientId, selectClient } = useClientContext();

  const [clients, setClients] = useState<Client[]>([]);
  const [membershipCount, setMembershipCount] = useState(0);
  const [credentialCount, setCredentialCount] = useState(0);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [clientNo, setClientNo] = useState("");
  const [clientName, setClientName] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [createClientOpen, setCreateClientOpen] = useState(false);
  const [clientSearch, setClientSearch] = useState("");
  const [clientStatusFilter, setClientStatusFilter] = useState<"all" | "active" | "inactive">("all");

  const selectedClient = clients.find((client) => client.id === selectedClientId) ?? null;
  const currentSelectedClientId = useRef(selectedClientId);
  useEffect(() => {
    currentSelectedClientId.current = selectedClientId;
  }, [selectedClientId]);
  const detailsRequestId = useRef(0);

  const filteredClients = clients.filter((client) => {
    const query = clientSearch.trim().toLowerCase();
    const matchesSearch = !query || [client.name, client.client_no, client.email]
      .some((value) => value.toLowerCase().includes(query));
    const matchesStatus = clientStatusFilter === "all" ||
      (clientStatusFilter === "active" ? client.is_active : !client.is_active);
    return matchesSearch && matchesStatus;
  });

  const loadClients = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await api.get<Client[]>("/platform/clients/");
      setClients(response.data);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDetails = useCallback(async () => {
    const requestId = ++detailsRequestId.current;
    const clientId = selectedClient?.id;

    if (!clientId) {
      setMembershipCount(0);
      setCredentialCount(0);
      setDetailsLoading(false);
      return;
    }

    setDetailsLoading(true);
    try {
      const [memberships, credentials] = await Promise.all([
        api.get<unknown>(`/platform/clients/${clientId}/memberships/`),
        api.get<unknown>(`/platform/clients/${clientId}/credentials/`),
      ]);

      if (
        requestId !== detailsRequestId.current ||
        currentSelectedClientId.current !== clientId
      ) return;

      const activeCount = (data: unknown): number => {
        const records = Array.isArray(data)
          ? data
          : data && typeof data === "object" &&
              Array.isArray((data as { results?: unknown }).results)
            ? (data as { results: unknown[] }).results
            : [];

        return records.filter(
          (record) =>
            record !== null &&
            typeof record === "object" &&
            (record as { is_active?: unknown }).is_active === true,
        ).length;
      };

      setMembershipCount(activeCount(memberships.data));
      setCredentialCount(activeCount(credentials.data));
    } catch (cause) {
      if (
        requestId === detailsRequestId.current &&
        currentSelectedClientId.current === clientId
      ) {
        setError(errorMessage(cause));
      }
    } finally {
      if (
        requestId === detailsRequestId.current &&
        currentSelectedClientId.current === clientId
      ) {
        setDetailsLoading(false);
      }
    }
  }, [selectedClient]);

  async function refreshPlatform() {
    await loadClients();
    await loadDetails();
  }

  useEffect(() => {
    if (accessLoading) return;

    if (!platformAdmin) {
      router.replace("/");
      return;
    }

    void Promise.resolve().then(() => {
      if (!accessLoading && platformAdmin) {
        return loadClients();
      }
    });
  }, [accessLoading, platformAdmin, router, loadClients]);

  useEffect(() => {
    if (accessLoading || !platformAdmin || !selectedClient?.id) return;

    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadDetails();
    });

    return () => {
      active = false;
      detailsRequestId.current += 1;
    };
  }, [accessLoading, platformAdmin, selectedClient?.id, loadDetails]);

  async function createClient(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await api.post<Client>("/platform/clients/", {
        client_no: clientNo.trim(),
        name: clientName.trim(),
        email: clientEmail.trim(),
      });
      setClients((current) => [...current, response.data]);
      setClientNo("");
      setClientName("");
      setClientEmail("");
      setCreateClientOpen(false);
      setNotice("Client created.");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function toggleClient() {
    if (!selectedClient) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await api.patch<Client>(
        `/platform/clients/${selectedClient.id}/`,
        { is_active: !selectedClient.is_active },
      );
      setClients((current) =>
        current.map((client) => client.id === response.data.id ? response.data : client),
      );
      setNotice(`Client ${response.data.is_active ? "activated" : "deactivated"}.`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  if (accessLoading || !platformAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-6">
        <p className="text-sm text-muted-foreground">
          {accessLoading ? "Verifying platform access…" : "Redirecting…"}
        </p>
      </div>
    );
  }

  const pageContent = (
    <div className="space-y-6">
<div className="flex items-start gap-3">
  <div className="rounded-xl border border-border p-3">
    <ShieldCheck className="size-6" />
  </div>
  <div>
    <h1 className="text-2xl font-semibold tracking-tight">Platform administration</h1>
    <p className="mt-1 text-sm text-muted-foreground">
      Create and manage HookRelay client workspaces.
    </p>
  </div>
  <div className="ml-auto">
    <Button
      variant="outline"
      onClick={() => void refreshPlatform()}
      disabled={loading || detailsLoading}
    >
      {loading || detailsLoading ? <LoaderCircle className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
      <span className="ml-2">Refresh</span>
    </Button>
  </div>
</div>

{error && (
  <div role="alert" className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
    <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
    <div>
      <p className="font-medium">Request could not be completed</p>
      <p className="mt-1">{error}</p>
      {error.includes("Platform Super Admin") && (
        <p className="mt-2 text-muted-foreground">
          Ask an existing platform administrator to grant your Gatekeeper account the
          <code className="mx-1 rounded bg-muted px-1">hookrelay.platform_admin</code>
          permission.
        </p>
      )}
    </div>
  </div>
)}

{notice && (
  <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm">
    {notice}
  </div>
)}

      <PlatformHealthPanel />

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardDescription>Total clients</CardDescription>
            <Building2 className="size-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold">{clients.length}</p>
            <p className="text-xs text-muted-foreground">Registered client workspaces</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardDescription>Active memberships</CardDescription>
            <Users className="size-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold">{detailsLoading ? "…" : membershipCount}</p>
            <p className="text-xs text-muted-foreground">
              Membership records for the selected client
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardDescription>Active credentials</CardDescription>
            <KeyRound className="size-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold">{detailsLoading ? "…" : credentialCount}</p>
            <p className="text-xs text-muted-foreground">
              Credential records for the selected client
            </p>
          </CardContent>
        </Card>
      </div>

  <Card>
    <CardHeader>
      <CardTitle>Client workspaces</CardTitle>
      <CardDescription>Create workspaces and manage their active status here.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      {selectedClient && (
        <div className="rounded-xl border border-border/70 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-medium">{selectedClient.name}</p>
              <p className="mt-1 text-sm text-muted-foreground">{selectedClient.client_no}</p>
              <p className="text-sm text-muted-foreground">{selectedClient.email}</p>
              <p className="mt-2 text-xs text-muted-foreground">ID: {selectedClient.id}</p>
            </div>
            <Status active={selectedClient.is_active} />
          </div>
          <Button
            className="mt-4"
            variant="outline"
            disabled={busy}
            onClick={() => void toggleClient()}
          >
            {selectedClient.is_active ? "Deactivate client" : "Activate client"}
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4">
        <div>
          <h3 className="text-sm font-semibold">Client workspaces</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Create a separate workspace for a client or integration.
          </p>
        </div>
        <Button onClick={() => {
          setError("");
          setCreateClientOpen(true);
        }}>
          <Plus className="mr-2 size-4" />
          Create client
        </Button>
      </div>

      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px]">
          <Input
            aria-label="Search client workspaces"
            placeholder="Search name, client number, or email…"
            value={clientSearch}
            onChange={(event) => setClientSearch(event.target.value)}
          />
          <select
            aria-label="Filter workspaces by status"
            className={fieldClass}
            value={clientStatusFilter}
            onChange={(event) => setClientStatusFilter(event.target.value as typeof clientStatusFilter)}
          >
            <option value="all">All statuses</option>
            <option value="active">Active only</option>
            <option value="inactive">Inactive only</option>
          </select>
        </div>

        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {filteredClients.length} of {clients.length} workspace{clients.length === 1 ? "" : "s"}
          </p>
          {(clientSearch || clientStatusFilter !== "all") && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setClientSearch("");
                setClientStatusFilter("all");
              }}
            >
              Clear filters
            </Button>
          )}
        </div>

        {loading ? (
          <p className="py-4 text-sm text-muted-foreground">Loading workspaces…</p>
        ) : filteredClients.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border/70 px-4 py-8 text-center">
            <p className="text-sm font-medium">No matching workspaces</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Try another search or clear your filters.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => {
                setClientSearch("");
                setClientStatusFilter("all");
              }}
            >
              Clear filters
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            {filteredClients.map((client) => {
              const isSelected = client.id === selectedClientId;
              return (
                <div
                  key={client.id}
                  className={`flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center ${
                    isSelected
                      ? "border-primary/50 bg-primary/5"
                      : "border-border/70"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">{client.name}</p>
                      {isSelected && <Badge variant="secondary">Selected</Badge>}
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {client.client_no} · {client.email}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-3 sm:justify-end">
                    <Status active={client.is_active} />
                    <Button
                      type="button"
                      variant={isSelected ? "secondary" : "outline"}
                      size="sm"
                      disabled={isSelected || !client.is_active}
                      onClick={() => selectClient(client.id)}
                    >
                      {isSelected ? "Current workspace" : "Select workspace"}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <Sheet open={createClientOpen} onOpenChange={setCreateClientOpen}>
        <SheetContent className="w-full gap-0 overflow-y-auto p-0 sm:max-w-lg">
          <SheetHeader className="border-b border-border/60 p-6 pr-14">
            <div className="mb-3 flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Building2 className="size-5" />
            </div>
            <SheetTitle className="text-lg font-semibold tracking-tight">
              Create a client workspace
            </SheetTitle>
            <SheetDescription>
              Set up a separate workspace for a client or integration.
            </SheetDescription>
          </SheetHeader>

          <form onSubmit={createClient} className="flex flex-1 flex-col gap-5 p-6">
            <div className="space-y-1.5">
              <label htmlFor="new-client-number" className="text-sm font-medium">
                Client number
              </label>
              <Input
                id="new-client-number"
                placeholder="e.g. acme"
                value={clientNo}
                onChange={(event) => setClientNo(event.target.value)}
                maxLength={50}
                autoComplete="off"
                required
              />
              <p className="text-xs text-muted-foreground">
                A unique identifier for this workspace.
              </p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="new-client-name" className="text-sm font-medium">
                Client name
              </label>
              <Input
                id="new-client-name"
                placeholder="e.g. Acme Corporation"
                value={clientName}
                onChange={(event) => setClientName(event.target.value)}
                maxLength={150}
                autoComplete="organization"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="new-client-email" className="text-sm font-medium">
                Contact email
              </label>
              <Input
                id="new-client-email"
                type="email"
                placeholder="team@example.com"
                value={clientEmail}
                onChange={(event) => setClientEmail(event.target.value)}
                autoComplete="email"
                required
              />
            </div>

            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
                <p>{error}</p>
              </div>
            )}

            <div className="mt-auto flex flex-col-reverse gap-2 border-t border-border/60 pt-5 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setCreateClientOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? (
                  <LoaderCircle className="mr-2 size-4 animate-spin" />
                ) : (
                  <Plus className="mr-2 size-4" />
                )}
                {busy ? "Creating workspace…" : "Create workspace"}
              </Button>
            </div>
          </form>
        </SheetContent>
      </Sheet>
    </CardContent>
  </Card>

<p className="text-xs text-muted-foreground">
  Platform access is enforced by the HookRelay API through Gatekeeper. Hiding this page or navigation item is not an authorization boundary.
</p>
    </div>
  );

  if (embedded) return pageContent;

  return (
    <div className="min-h-screen bg-muted/30">
      <div className="flex min-h-screen">
        <DashboardSidebar />
        <main className="min-w-0 flex-1">
          <DashboardHeader
            title="Platform administration"
            description="Client workspace management"
          />
          <DashboardContent>{pageContent}</DashboardContent>
        </main>
      </div>
    </div>
  );
}
