"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import axios from "axios";
import { Copy, Eye, EyeOff, KeyRound, LoaderCircle, Plus, RefreshCw, Users } from "lucide-react";

import { DashboardSidebar } from "@/components/dashboard/dashboard-navigation";
import { DashboardHeader } from "@/components/dashboard/dashboard-header";
import { useClientContext } from "@/components/providers/client-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api/client";

type Role = "admin" | "operator" | "viewer";

type Membership = {
  id: number;
  client_id: string;
  gatekeeper_user_id: string;
  role: Role;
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
  token_notice?: string;
};

type Props = { kind: "team" | "credentials"; embedded?: boolean };

function errorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const data = error.response?.data;

    if (status === 401) return "Your session has expired. Please sign in again.";

    if (data && typeof data === "object") {
      const detail = (data as Record<string, unknown>).detail;
      if (status === 403 && typeof detail === "string" && detail.trim()) {
        return detail;
      }
    }

    if (status === 403) {
      return "Workspace administrator permission is required for this operation.";
    }

    if (data && typeof data === "object") {
      const messages = Object.entries(data as Record<string, unknown>)
        .map(([key, value]) => {
          const detail = Array.isArray(value)
            ? value.join(", ")
            : typeof value === "string"
              ? value
              : "";
          return detail ? `${key}: ${detail}` : "";
        })
        .filter(Boolean);

      if (messages.length) return messages.join(" · ");
    }

    if (!error.response) return "Cannot reach HookRelay. Check that the dashboard and backend are running.";
  }

  return error instanceof Error ? error.message : "The request failed.";
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "Never";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unknown"
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function Status({ active }: { active: boolean }) {
  return (
    <Badge variant="outline" className={active ? "text-emerald-600" : "text-muted-foreground"}>
      {active ? "Active" : "Inactive"}
    </Badge>
  );
}

export function WorkspaceAdminPage({ kind, embedded = false }: Props) {
  const router = useRouter();
  const {
    loading: accessLoading,
    platformAdmin,
    selectedClientId,
    selectedMembership,
  } = useClientContext();

  const isWorkspaceAdmin =
    !platformAdmin &&
    selectedMembership !== null &&
    selectedMembership.membership_id > 0 &&
    selectedMembership.role === "admin";

  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [userId, setUserId] = useState("");
  const [role, setRole] = useState<Role>("viewer");
  const [credentialName, setCredentialName] = useState("");
  const [issued, setIssued] = useState<IssuedCredential | null>(null);
  const [issuedClientId, setIssuedClientId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [revealedCredentialId, setRevealedCredentialId] = useState<string | null>(null);
  const [revealedToken, setRevealedToken] = useState("");
  const [revealedTokenClientId, setRevealedTokenClientId] = useState<string | null>(null);
  const [revealBusy, setRevealBusy] = useState(false);
  const [revealedCopied, setRevealedCopied] = useState(false);

  const currentClientId = useRef(selectedClientId);
  useEffect(() => {
    currentClientId.current = selectedClientId;
  }, [selectedClientId]);
  const loadRequestId = useRef(0);

  const load = useCallback(async (clientId: string) => {
    const requestId = ++loadRequestId.current;
    setLoading(true);
    setError("");

    try {
      if (kind === "team") {
        const response = await api.get<Membership[]>(`/clients/${clientId}/memberships/`);
        if (
          requestId !== loadRequestId.current ||
          currentClientId.current !== clientId
        ) return;
        setMemberships(response.data);
      } else {
        const response = await api.get<Credential[]>(`/clients/${clientId}/credentials/`);
        if (
          requestId !== loadRequestId.current ||
          currentClientId.current !== clientId
        ) return;
        setCredentials(response.data);
      }
    } catch (cause) {
      if (
        requestId !== loadRequestId.current ||
        currentClientId.current !== clientId
      ) return;

      setError(errorMessage(cause));
      if (kind === "team") setMemberships([]);
      else setCredentials([]);
    } finally {
      if (
        requestId === loadRequestId.current &&
        currentClientId.current === clientId
      ) {
        setLoading(false);
      }
    }
  }, [kind]);

  useEffect(() => {
    if (accessLoading) return;

    const canAccessPage = platformAdmin || isWorkspaceAdmin;

    if (!canAccessPage) {
      router.replace("/");
      return;
    }

    if (!selectedClientId) {
      let active = true;
      void Promise.resolve().then(() => {
        if (!active) return;
        setLoading(false);
        setError("No active workspace is selected.");
      });
      return () => {
        active = false;
        loadRequestId.current += 1;
      };
    }

    let active = true;

    // Defer effect-triggered state updates and clear any one-time secret
    // when changing workspaces or page types.
    void Promise.resolve().then(() => {
      if (!active) return;

      setIssued(null);
      setIssuedClientId(null);
      setCopied(false);
      setShowToken(false);
      setRevealedCredentialId(null);
      setRevealedToken("");
      setRevealedTokenClientId(null);
      setRevealedCopied(false);
      setNotice("");
      return load(selectedClientId);
    });

    return () => {
      active = false;
      loadRequestId.current += 1;
    };
  }, [accessLoading, isWorkspaceAdmin, platformAdmin, kind, selectedClientId, load, router]);

  async function createMembership(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedClientId) return;

    setBusy(true);
    setError("");
    setNotice("");

    try {
      await api.post(`/clients/${selectedClientId}/memberships/`, {
        gatekeeper_user_id: userId.trim(),
        role,
      });
      setUserId("");
      await load(selectedClientId);
      setNotice("Workspace membership saved.");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function updateMembership(membership: Membership, changes: Partial<Pick<Membership, "role" | "is_active">>) {
    if (!selectedClientId) return;

    setBusy(true);
    setError("");
    setNotice("");

    try {
      const response = await api.patch<Membership>(
        `/clients/${selectedClientId}/memberships/${membership.id}/`,
        changes,
      );
      setMemberships(current =>
        current.map(item => item.id === response.data.id ? response.data : item),
      );
      setNotice("Membership updated.");
    } catch (cause) {
      setError(errorMessage(cause));
      // Reload authoritative state, including last-admin protection outcomes.
      await load(selectedClientId);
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
    setShowToken(false);

    try {
      const response = await api.post<IssuedCredential>(
        `/clients/${selectedClientId}/credentials/`,
        { name: credentialName.trim() },
      );
      setIssued(response.data);
      setIssuedClientId(selectedClientId);
      setCredentials(current => [response.data, ...current.filter(item => item.id !== response.data.id)]);
      setCredentialName("");
      setNotice("Credential created. You can reveal this active key later from the credentials list.");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function rotateCredential(credential: Credential) {
    if (!selectedClientId || !credential.is_active) return;

    const confirmed = window.confirm(
      `Rotate "${credential.name}"? The selected key will be revoked immediately, which may interrupt integrations still using it. Continue only when ready to configure the replacement.`,
    );
    if (!confirmed) return;

    setBusy(true);
    setError("");
    setNotice("");
    setIssued(null);
    setCopied(false);
    setShowToken(false);

    try {
      const response = await api.post<IssuedCredential>(
        `/clients/${selectedClientId}/credentials/${credential.id}/rotate/`,
      );

      setIssued(response.data);
      setIssuedClientId(selectedClientId);
      setCredentials(current => [
        response.data,
        ...current.map(item => item.id === credential.id
          ? { ...item, is_active: false, revoked_at: new Date().toISOString() }
          : item).filter(item => item.id !== response.data.id),
      ]);
      setRevealedCredentialId(null);
      setRevealedToken("");
      setNotice(`Replacement key created and the selected old key revoked. Configure the new key now.`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function toggleCredentialReveal(credential: Credential) {
    if (!selectedClientId || !credential.is_active) return;

    if (revealedTokenClientId === selectedClientId && revealedCredentialId === credential.id) {
      setRevealedCredentialId(null);
      setRevealedToken("");
      setRevealedCopied(false);
      return;
    }

    setRevealBusy(true);
    setError("");
    setRevealedCredentialId(null);
    setRevealedToken("");
    setRevealedCopied(false);
    try {
      const response = await api.get<{ token: string }>(
        `/clients/${selectedClientId}/credentials/${credential.id}/token/`,
        { headers: { "Cache-Control": "no-store" } },
      );
      setRevealedCredentialId(credential.id);
      setRevealedToken(response.data.token);
      setRevealedTokenClientId(selectedClientId);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setRevealBusy(false);
    }
  }

  async function copyRevealedToken() {
    if (!revealedToken) return;
    try {
      await navigator.clipboard.writeText(revealedToken);
      setRevealedCopied(true);
      setNotice("Credential token copied.");
    } catch {
      setError("Clipboard access failed. You can select and copy the revealed token manually.");
    }
  }

  async function revokeCredential(credential: Credential) {
    if (!selectedClientId || !window.confirm(`Revoke credential "${credential.name}"? This cannot be undone.`)) return;

    setBusy(true);
    setError("");
    setNotice("");

    try {
      const response = await api.post<Credential>(
        `/clients/${selectedClientId}/credentials/${credential.id}/revoke/`,
      );
      setCredentials(current =>
        current.map(item => item.id === response.data.id ? response.data : item),
      );
      if (revealedTokenClientId === selectedClientId && revealedCredentialId === credential.id) {
        setRevealedCredentialId(null);
        setRevealedToken("");
        setRevealedCopied(false);
      }
      if (issued?.id === credential.id) {
        setIssued(null);
        setCopied(false);
      }
      setNotice("Credential revoked.");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function copyToken() {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued.token);
      setCopied(true);
      setNotice("Credential token copied.");
    } catch {
      setError("Clipboard access failed. Copy the token manually from the field.");
    }
  }

  if (accessLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle className="size-4 animate-spin" /> Loading workspace administration…
      </div>
    );
  }

  const canManageCredentials = platformAdmin || isWorkspaceAdmin;
  const canAccessPage = platformAdmin || isWorkspaceAdmin;

  if (!canAccessPage) {
    return <div className="p-8 text-sm text-muted-foreground">Checking workspace permissions…</div>;
  }

  const teamPage = kind === "team";

  return (
    <div className={embedded ? "space-y-6" : "min-h-screen bg-muted/30"}>
      {!embedded && <DashboardSidebar fixed />}

      <div className={embedded ? "min-w-0" : "lg:pl-64"}>
        {!embedded && (
          <DashboardHeader
            title={teamPage ? "Team & access" : "API credentials"}
            description="Workspace access and credential management"
          />
        )}

        <main className={embedded ? "space-y-6" : "mx-auto w-full max-w-[1600px] space-y-6 p-4 sm:p-6 lg:p-8"}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">
                {teamPage ? "Team & access" : "API credentials"}
              </h1>
              <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                {teamPage
                  ? "Manage who can access this workspace and what role they have."
                  : "Manage credentials for this workspace. Active secret tokens can be revealed by authorized administrators."}
              </p>
            </div>
            <Button type="button" variant="outline" onClick={() => selectedClientId && void load(selectedClientId)} disabled={loading || busy}>
              <RefreshCw className="size-4" /> Refresh
            </Button>
          </div>

          {error && <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</div>}
          {notice && <div role="status" className="rounded-xl border border-border/60 px-4 py-3 text-sm">{notice}</div>}

          {teamPage ? (
            <>
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><Users className="size-4" /> Add workspace member</CardTitle>
                  <CardDescription>Enter the Gatekeeper user UUID for the person who should access this workspace.</CardDescription>
                </CardHeader>
                <CardContent>
                  <form onSubmit={createMembership} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px_auto]">
                    <Input
                      value={userId}
                      onChange={event => setUserId(event.target.value)}
                      placeholder="Gatekeeper user UUID"
                      aria-label="Gatekeeper user UUID"
                      required
                      pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}"
                      title="Enter a valid Gatekeeper user UUID."
                    />
                    <select className="h-9 rounded-xl border border-border/70 bg-background px-3 text-sm" value={role} onChange={event => setRole(event.target.value as Role)} aria-label="New member role">
                      <option value="viewer">Viewer</option>
                      <option value="operator">Operator</option>
                      <option value="admin">Admin</option>
                    </select>
                    <Button type="submit" disabled={busy || !selectedClientId}><Plus className="size-4" /> Add member</Button>
                  </form>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Workspace members</CardTitle>
                  <CardDescription>Changing a member to inactive revokes their workspace access. At least one active administrator must remain.</CardDescription>
                </CardHeader>
                <CardContent>
                  {loading ? <p className="text-sm text-muted-foreground">Loading members…</p> : memberships.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No memberships found for this workspace.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="p-3">Gatekeeper user ID</th><th className="p-3">Role</th><th className="p-3">Status</th><th className="p-3">Created</th><th className="p-3">Actions</th></tr></thead>
                        <tbody>
                          {memberships.map(member => (
                            <tr key={member.id} className="border-b border-border/50">
                              <td className="max-w-56 break-all p-3 font-mono text-xs">{member.gatekeeper_user_id}</td>
                              <td className="p-3">
                                <select className="h-8 rounded-lg border border-border/70 bg-background px-2" value={member.role} disabled={busy} aria-label={`Role for ${member.gatekeeper_user_id}`} onChange={event => void updateMembership(member, { role: event.target.value as Role })}>
                                  <option value="admin">Admin</option><option value="operator">Operator</option><option value="viewer">Viewer</option>
                                </select>
                              </td>
                              <td className="p-3"><Status active={member.is_active} /></td>
                              <td className="p-3 text-muted-foreground">{formatDate(member.created_at)}</td>
                              <td className="p-3">
                                <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void updateMembership(member, { is_active: !member.is_active })}>
                                  {member.is_active ? "Deactivate" : "Reactivate"}
                                </Button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          ) : (
            <>
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><KeyRound className="size-4" /> Create credential</CardTitle>
                  <CardDescription>Choose a recognizable name for the service or integration that will use this credential.</CardDescription>
                </CardHeader>
                <CardContent>
                  <form onSubmit={createCredential} className="flex flex-col gap-3 sm:flex-row">
                    <Input value={credentialName} onChange={event => setCredentialName(event.target.value)} placeholder="e.g. Production webhook worker" aria-label="Credential name" maxLength={100} required />
                    <Button type="submit" disabled={busy || !selectedClientId}><Plus className="size-4" /> Create credential</Button>
                  </form>
                </CardContent>
              </Card>

              {issued && issuedClientId === selectedClientId && (
                <Card className="border-primary/30">
                  <CardHeader>
                    <CardTitle>Copy your new credential</CardTitle>
                    <CardDescription>This token is shown once. Store it securely; leaving this page or switching workspaces clears it from the interface.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Input
                        readOnly
                        type={showToken ? "text" : "password"}
                        value={issued.token}
                        aria-label="New credential token"
                        className="font-mono text-xs"
                        autoComplete="off"
                        spellCheck={false}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setShowToken(current => !current)}
                        aria-label={showToken ? "Hide credential token" : "Show credential token"}
                        aria-pressed={showToken}
                      >
                        {showToken ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                        {showToken ? "Hide" : "Show"}
                      </Button>
                      <Button type="button" onClick={() => void copyToken()}>
                        <Copy className="size-4" /> {copied ? "Copied" : "Copy token"}
                      </Button>
                    </div>
                    {issued.token_notice && <p className="text-xs text-muted-foreground">{issued.token_notice}</p>}
                  </CardContent>
                </Card>
              )}

              <Card>
                <CardHeader>
                  <CardTitle>Workspace credentials</CardTitle>
                  <CardDescription>Active credentials with encrypted token storage can be revealed by workspace admins. Legacy keys created before secure token storage cannot be recovered; rotate one to replace it. Rotation immediately revokes the selected old key.</CardDescription>
                </CardHeader>
                <CardContent>
                  {loading ? <p className="text-sm text-muted-foreground">Loading credentials…</p> : credentials.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No credentials found for this workspace.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="p-3">Name</th><th className="p-3">Key prefix</th><th className="p-3">Status</th><th className="p-3">Created</th><th className="p-3">Last used</th><th className="p-3">Action</th></tr></thead>
                        <tbody>
                          {credentials.map(credential => (
                            <tr key={credential.id} className="border-b border-border/50">
                              <td className="p-3 font-medium">{credential.name}</td>
                              <td className="p-3 font-mono text-xs">{credential.key_prefix}</td>
                              <td className="p-3"><Status active={credential.is_active} /></td>
                              <td className="p-3 text-muted-foreground">{formatDate(credential.created_at)}</td>
                              <td className="p-3 text-muted-foreground">{formatDate(credential.last_used_at)}</td>
                              <td className="p-3">
                                <div className="flex flex-wrap gap-2">
                                  {credential.is_active && canManageCredentials && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={busy || revealBusy}
                                      onClick={() => void toggleCredentialReveal(credential)}
                                      aria-label={revealedTokenClientId === selectedClientId && revealedCredentialId === credential.id ? "Hide API key" : "Show API key"}
                                    >
                                      {revealedTokenClientId === selectedClientId && revealedCredentialId === credential.id ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
                                      {revealedTokenClientId === selectedClientId && revealedCredentialId === credential.id ? "Hide" : "Show"}
                                    </Button>
                                  )}
                                  {credential.is_active && revealedTokenClientId === selectedClientId && revealedCredentialId === credential.id && revealedToken && (
                                    <div className="flex basis-full flex-col gap-2 rounded-md border p-3">
                                      <Input readOnly type="text" value={revealedToken} aria-label={`API key for ${credential.name}`} className="font-mono text-xs" autoComplete="off" spellCheck={false} />
                                      <Button type="button" size="sm" variant="outline" onClick={() => void copyRevealedToken()}>
                                        <Copy className="size-3" /> {revealedCopied ? "Copied" : "Copy key"}
                                      </Button>
                                    </div>
                                  )}
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={busy || !credential.is_active}
                                    onClick={() => void rotateCredential(credential)}
                                  >
                                    <RefreshCw className="size-3" /> Rotate API Key
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="destructive"
                                    disabled={busy || !credential.is_active}
                                    onClick={() => void revokeCredential(credential)}
                                  >
                                    Revoke
                                  </Button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
