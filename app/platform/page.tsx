"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import axios from "axios";
import {
  AlertCircle,
  Check,
  Copy,
  KeyRound,
  LoaderCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  Users,
  Building2,
} from "lucide-react";

import { DashboardNavigation, MobileDashboardDrawer } from "@/components/dashboard/dashboard-navigation";
import { useClientContext } from "@/components/providers/client-provider";
import { ThemeToggle } from "@/components/shared/theme-toggle";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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

type Membership = {
  id: number;
  client_id: string;
  gatekeeper_user_id: string;
  email?: string | null;
  role: "admin" | "operator" | "viewer";
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

type Credential = {
  id: string;
  client_id: string;
  name: string;
  key_prefix: string;
  is_active: boolean;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

type IssuedCredential = Credential & {
  token: string;
  token_notice: string;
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

function formatDate(value: string | null): string {
  if (!value) return "Never";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unknown"
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
}

function Status({ active }: { active: boolean }) {
  return (
    <Badge variant="outline" className={active ? "text-emerald-600" : "text-muted-foreground"}>
      {active ? "Active" : "Inactive"}
    </Badge>
  );
}

export default function PlatformPage() {
  const router = useRouter();
  const { platformAdmin, loading: accessLoading, selectedClientId, selectClient } = useClientContext();

  const [clients, setClients] = useState<Client[]>([]);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [loading, setLoading] = useState(true);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [issued, setIssued] = useState<IssuedCredential | null>(null);
  const [copied, setCopied] = useState(false);
  const detailsRequestIdRef = useRef(0);

  const [clientNo, setClientNo] = useState("");
  const [clientName, setClientName] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [createClientOpen, setCreateClientOpen] = useState(false);
  const [userId, setUserId] = useState("");
  const [role, setRole] = useState<Membership["role"]>("viewer");
  const [credentialName, setCredentialName] = useState("");
  const [clientSearch, setClientSearch] = useState("");
  const [clientStatusFilter, setClientStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [membershipSearch, setMembershipSearch] = useState("");
  const [membershipRoleFilter, setMembershipRoleFilter] = useState<"all" | Membership["role"]>("all");
  const [membershipStatusFilter, setMembershipStatusFilter] = useState<"all" | "active" | "inactive">("all");

  const selectedClient = clients.find((client) => client.id === selectedClientId) ?? null;
  const filteredClients = clients.filter((client) => {
    const query = clientSearch.trim().toLowerCase();
    const matchesSearch = !query || [client.name, client.client_no, client.email]
      .some((value) => value.toLowerCase().includes(query));
    const matchesStatus = clientStatusFilter === "all" ||
      (clientStatusFilter === "active" ? client.is_active : !client.is_active);
    return matchesSearch && matchesStatus;
  });

  const filteredMemberships = memberships.filter((membership) => {
    const query = membershipSearch.trim().toLowerCase();
    const matchesSearch = !query || [
      membership.email ?? "",
      membership.gatekeeper_user_id,
      String(membership.id),
    ].some((value) => value.toLowerCase().includes(query));
    const matchesRole = membershipRoleFilter === "all" || membership.role === membershipRoleFilter;
    const matchesStatus = membershipStatusFilter === "all" ||
      (membershipStatusFilter === "active" ? membership.is_active : !membership.is_active);
    return matchesSearch && matchesRole && matchesStatus;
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

  const loadDetails = useCallback(async (clientId: string) => {
    const requestId = ++detailsRequestIdRef.current;

    if (!clientId) {
      setMemberships([]);
      setCredentials([]);
      setDetailsLoading(false);
      return;
    }

    setDetailsLoading(true);
    setError("");
    try {
      const [membershipResponse, credentialResponse] = await Promise.all([
        api.get<Membership[]>(`/platform/clients/${clientId}/memberships/`),
        api.get<Credential[]>(`/platform/clients/${clientId}/credentials/`),
      ]);

      if (requestId !== detailsRequestIdRef.current) return;
      setMemberships(membershipResponse.data);
      setCredentials(credentialResponse.data);
    } catch (cause) {
      if (requestId !== detailsRequestIdRef.current) return;
      setError(errorMessage(cause));
      setMemberships([]);
      setCredentials([]);
    } finally {
      if (requestId === detailsRequestIdRef.current) {
        setDetailsLoading(false);
      }
    }
  }, []);

  async function refreshPlatform() {
    await loadClients();
    await loadDetails(selectedClientId ?? "");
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
    if (accessLoading || !platformAdmin) return;

    void Promise.resolve().then(() => {
      if (!platformAdmin) return;

      setMemberships([]);
      setCredentials([]);
      setIssued(null);
      setCopied(false);

      return loadDetails(selectedClientId ?? "");
    });
  }, [accessLoading, platformAdmin, selectedClientId, loadDetails]);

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

  async function createMembership(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedClientId) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.post(`/platform/clients/${selectedClientId}/memberships/`, {
        gatekeeper_user_id: userId.trim(),
        role,
      });
      setUserId("");
      await loadDetails(selectedClientId);
      setNotice("Membership created.");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function updateMembership(membership: Membership, changes: Partial<Membership>) {
    if (!selectedClientId) return;
    setBusy(true);
    setError("");
    try {
      const response = await api.patch<Membership>(
        `/platform/clients/${selectedClientId}/memberships/${membership.id}/`,
        changes,
      );
      setMemberships((current) =>
        current.map((item) => item.id === response.data.id ? response.data : item),
      );
      setNotice("Membership updated.");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function createCredential(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedClientId) return;
    setBusy(true);
    setError("");
    setNotice("");
    setIssued(null);
    setCopied(false);
    try {
      const response = await api.post<IssuedCredential>(
        `/platform/clients/${selectedClientId}/credentials/`,
        { name: credentialName.trim() },
      );
      setIssued(response.data);
      setCredentials((current) => [response.data, ...current]);
      setCredentialName("");
      setNotice("Credential issued. Copy the token now; it cannot be retrieved later.");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function revokeCredential(credential: Credential) {
    if (!selectedClientId || !window.confirm(`Revoke credential "${credential.name}"?`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await api.post<Credential>(
        `/platform/clients/${selectedClientId}/credentials/${credential.id}/revoke/`,
      );
      setCredentials((current) =>
        current.map((item) => item.id === response.data.id ? response.data : item),
      );
      if (issued?.id === credential.id) setIssued(null);
      setNotice("Credential revoked.");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function copyIssuedToken() {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued.token);
      setCopied(true);
      setNotice("Token copied to clipboard.");
    } catch {
      setError("Clipboard access failed. Select and copy the token manually.");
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

  return (
    <div className="min-h-screen bg-background">
      <div className="flex min-h-screen">
        <aside className="hidden w-64 shrink-0 border-r border-border/60 bg-card/40 lg:block">
          <DashboardNavigation />
        </aside>

        <main className="min-w-0 flex-1">
          <header className="flex h-16 items-center justify-between border-b border-border/60 px-4 sm:px-8">
            <div className="flex items-center gap-3">
              <MobileDashboardDrawer />
              <div>
                <p className="text-sm font-semibold">Platform administration</p>
                <p className="text-xs text-muted-foreground">Clients, access and credentials</p>
              </div>
            </div>
            <ThemeToggle />
          </header>

          <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-8">
            <div className="flex items-start gap-3">
              <div className="rounded-xl border border-border p-3">
                <ShieldCheck className="size-6" />
              </div>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight">Platform administration</h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  Manage HookRelay client workspaces, Gatekeeper memberships and machine credentials.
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

            <div className="grid gap-4 md:grid-cols-3">
              <Card>
                <CardContent className="flex items-center gap-3 pt-4">
                  <Building2 className="size-5 text-muted-foreground" />
                  <div>
                    <p className="text-2xl font-semibold">{clients.length}</p>
                    <p className="text-xs text-muted-foreground">Total clients</p>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="flex items-center gap-3 pt-4">
                  <Users className="size-5 text-muted-foreground" />
                  <div>
                    <p className="text-2xl font-semibold">{memberships.filter((item) => item.is_active).length}</p>
                    <p className="text-xs text-muted-foreground">Active memberships in selected client</p>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="flex items-center gap-3 pt-4">
                  <KeyRound className="size-5 text-muted-foreground" />
                  <div>
                    <p className="text-2xl font-semibold">{credentials.filter((item) => item.is_active).length}</p>
                    <p className="text-xs text-muted-foreground">Active credentials in selected client</p>
                  </div>
                </CardContent>
              </Card>
            </div>

            <Tabs defaultValue="workspaces" className="w-full">
              <TabsList className="grid h-auto w-full grid-cols-3 sm:w-fit">
                <TabsTrigger value="workspaces">Workspaces</TabsTrigger>
                <TabsTrigger value="access">Access</TabsTrigger>
                <TabsTrigger value="credentials">Credentials</TabsTrigger>
              </TabsList>

              <TabsContent value="workspaces" className="mt-4">
              <Card>
                <CardHeader>
                  <CardTitle>Client workspaces</CardTitle>
                  <CardDescription>Create workspaces here; manage access and credentials for the active workspace selected on Overview.</CardDescription>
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
                          Set up a workspace to manage its access, integrations, and credentials.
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
              </TabsContent>

              <TabsContent value="access" className="mt-4">
                <div className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle>Grant workspace access</CardTitle>
                  <CardDescription>
                    Enter the UUID of an existing Gatekeeper user. This does not create a Gatekeeper account.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <form onSubmit={createMembership} className="space-y-3">
                    <label className="block space-y-1.5 text-sm">
                      <span className="font-medium">Gatekeeper user UUID</span>
                      <Input
                        value={userId}
                        onChange={(event) => setUserId(event.target.value)}
                        placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                        pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}"
                        required
                        disabled={!selectedClient || !selectedClient.is_active}
                      />
                    </label>
                    <label className="block space-y-1.5 text-sm">
                      <span className="font-medium">Workspace role</span>
                      <select
                        className={fieldClass}
                        value={role}
                        onChange={(event) => setRole(event.target.value as Membership["role"])}
                        disabled={!selectedClient || !selectedClient.is_active}
                      >
                        <option value="viewer">Viewer — read-only</option>
                        <option value="operator">Operator — operational writes</option>
                        <option value="admin">Admin — workspace administration</option>
                      </select>
                    </label>
                    <Button type="submit" disabled={busy || !selectedClient || !selectedClient.is_active} className="w-full">
                      <Plus className="mr-2 size-4" /> Add membership
                    </Button>
                  </form>
                </CardContent>
              </Card>

            <Card>
              <CardHeader>
                <CardTitle>Memberships</CardTitle>
                <CardDescription>Active status and role apply only to the selected workspace.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  <Input
                    aria-label="Search memberships"
                    placeholder="Search email, UUID, or membership #"
                    value={membershipSearch}
                    onChange={(event) => setMembershipSearch(event.target.value)}
                    disabled={detailsLoading}
                  />
                  <select
                    aria-label="Filter memberships by role"
                    className={fieldClass}
                    value={membershipRoleFilter}
                    onChange={(event) => setMembershipRoleFilter(event.target.value as typeof membershipRoleFilter)}
                    disabled={detailsLoading}
                  >
                    <option value="all">All roles</option>
                    <option value="admin">Admin</option>
                    <option value="operator">Operator</option>
                    <option value="viewer">Viewer</option>
                  </select>
                  <select
                    aria-label="Filter memberships by status"
                    className={fieldClass}
                    value={membershipStatusFilter}
                    onChange={(event) => setMembershipStatusFilter(event.target.value as typeof membershipStatusFilter)}
                    disabled={detailsLoading}
                  >
                    <option value="all">All statuses</option>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
                {detailsLoading ? (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" /> Loading memberships…</p>
                ) : memberships.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No memberships found for this client.</p>
                ) : filteredMemberships.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No memberships match these search and filter settings.</p>
                ) : (
                  <div className="space-y-3">
                    {filteredMemberships.map((membership) => (
                      <div key={membership.id} className="flex flex-col gap-3 rounded-xl border border-border/70 p-3 sm:flex-row sm:items-center">
                        <div className="min-w-0 flex-1">
                          <p className="break-all text-sm">{membership.email || membership.gatekeeper_user_id}</p>
                          <p className="mt-1 text-xs text-muted-foreground">Membership #{membership.id}</p>
                        </div>
                        <select
                          aria-label={`Role for membership ${membership.id}`}
                          className={`${fieldClass} sm:w-44`}
                          value={membership.role}
                          disabled={busy}
                          onChange={(event) => void updateMembership(membership, { role: event.target.value as Membership["role"] })}
                        >
                          <option value="viewer">Viewer</option>
                          <option value="operator">Operator</option>
                          <option value="admin">Admin</option>
                        </select>
                        <Status active={membership.is_active} />
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => void updateMembership(membership, { is_active: !membership.is_active })}
                        >
                          {membership.is_active ? "Deactivate" : "Activate"}
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
                </div>
              </TabsContent>

              <TabsContent value="credentials" className="mt-4">
            <Card>
              <CardHeader>
                <CardTitle>Integration credentials</CardTitle>
                <CardDescription>
                  Machine credentials are scoped to this client. Stored secrets are never returned by list requests.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={createCredential} className="flex flex-col gap-3 sm:flex-row">
                  <Input
                    aria-label="Credential name"
                    placeholder="Credential name (e.g. Salesforce production)"
                    value={credentialName}
                    onChange={(event) => setCredentialName(event.target.value)}
                    maxLength={100}
                    required
                    disabled={!selectedClient || !selectedClient.is_active}
                  />
                  <Button type="submit" disabled={busy || !selectedClient || !selectedClient.is_active} className="shrink-0">
                    <Plus className="mr-2 size-4" /> Issue credential
                  </Button>
                </form>

                {issued && (
                  <div className="space-y-3 rounded-xl border border-amber-500/40 bg-amber-500/5 p-4">
                    <p className="font-medium">Copy this token now</p>
                    <p className="text-sm text-muted-foreground">
                      This secret is shown only once. Store it in your secret manager; do not commit it or place it in client-side configuration.
                    </p>
                    <code className="block overflow-x-auto break-all rounded-lg bg-muted p-3 text-xs">{issued.token}</code>
                    <Button type="button" onClick={() => void copyIssuedToken()} variant="outline">
                      {copied ? <Check className="mr-2 size-4" /> : <Copy className="mr-2 size-4" />}
                      {copied ? "Copied" : "Copy token"}
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => setIssued(null)}>
                      Hide token
                    </Button>
                  </div>
                )}

                {detailsLoading ? (
                  <p className="text-sm text-muted-foreground">Loading credentials…</p>
                ) : credentials.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No credentials found for this client.</p>
                ) : (
                  <div className="space-y-3">
                    {credentials.map((credential) => (
                      <div key={credential.id} className="flex flex-col gap-3 rounded-xl border border-border/70 p-3 sm:flex-row sm:items-center">
                        <KeyRound className="hidden size-5 text-muted-foreground sm:block" />
                        <div className="min-w-0 flex-1">
                          <p className="font-medium">{credential.name}</p>
                          <p className="mt-1 font-mono text-xs text-muted-foreground">{credential.key_prefix}…</p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            Created {formatDate(credential.created_at)} · Last used {formatDate(credential.last_used_at)}
                          </p>
                        </div>
                        <Status active={credential.is_active} />
                        {credential.is_active && (
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            disabled={busy}
                            onClick={() => void revokeCredential(credential)}
                          >
                            Revoke
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
              </TabsContent>
            </Tabs>

            <p className="text-xs text-muted-foreground">
              Platform access is enforced by the HookRelay API through Gatekeeper. Hiding this page or navigation item is not an authorization boundary.
            </p>
          </div>
        </main>
      </div>
    </div>
  );
}
