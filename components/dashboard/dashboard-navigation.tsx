"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useClientContext } from "@/components/providers/client-provider";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  Activity,
  LayoutDashboard,
  Menu,
  Radio,
  Webhook,
  Zap,
  LogOut,
  LoaderCircle,
  ShieldCheck,
  Users,
  KeyRound,
  FlaskConical,
} from "lucide-react";

const navigation = [
  { label: "Overview", href: "/", icon: LayoutDashboard },
  { label: "Deliveries", href: "/deliveries", icon: Activity },
  { label: "Events", href: "/events", icon: Radio },
  { label: "Scenario Lab", href: "/scenario-lab", icon: FlaskConical },
  { label: "Endpoints", href: "/endpoints", icon: Webhook },
  { label: "Analytics", href: "/analytics", icon: Zap },
  { label: "Team", href: "/team", icon: Users },
  { label: "Credentials", href: "/credentials", icon: KeyRound },
  { label: "Platform", href: "/platform", icon: ShieldCheck },
  { label: "Control Room", href: "/control-room", icon: Activity },
];


export function WorkspaceSelector({ compact = false }: { compact?: boolean } = {}) {
  const {
    memberships,
    loading,
    error,
    selectClient,
    reloadMemberships,
    platformAdmin,
    selectedMembership,
  } = useClientContext();

  return (
    <div className={compact ? "flex min-w-0 items-center gap-2" : "space-y-2 px-3 pb-4"}>
      <label className={compact ? "hidden whitespace-nowrap text-xs font-medium text-muted-foreground xl:block" : "block text-xs font-medium text-muted-foreground"}>
        Active workspace
      </label>
      {platformAdmin ? (
        <Select
          value={selectedMembership?.name ?? ""}
          onValueChange={(value) => {
            if (typeof value === "string" && value) selectClient(value);
          }}
          disabled={loading || memberships.length === 0}
        >
          <SelectTrigger className={compact ? "w-36 sm:w-44 xl:w-52" : "w-full"} aria-label="Active workspace">
            <SelectValue placeholder={loading ? "Loading workspaces…" : "Select workspace"} />
          </SelectTrigger>
          <SelectContent>
            {memberships.map((membership) => (
              <SelectItem key={membership.client_id} value={membership.client_id}>
                {membership.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <div className={compact ? "max-w-52 truncate rounded-md border border-border/60 px-3 py-2 text-sm" : "rounded-md border border-border/60 px-3 py-2 text-sm"}>
          {loading ? "Loading workspace…" : selectedMembership?.name ?? "No workspace assigned"}
        </div>
      )}
      {!loading && memberships.length === 0 && (
        <p className="text-xs text-muted-foreground">
          No active client workspaces are assigned to your account.
        </p>
      )}
      {error && (
        <div className="space-y-2">
          <p role="alert" className="text-xs text-destructive">{error}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void reloadMemberships()}
          >
            Retry
          </Button>
        </div>
      )}
    </div>
  );
}

function LogoutButton({ onLoggedOut }: { onLoggedOut?: () => void }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  async function logout() {
    setLoading(true);
    setError(false);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) {
        setError(true);
        return;
      }
      onLoggedOut?.();
      router.replace("/login");
      router.refresh();
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="px-4 py-3">
      <Button
        type="button"
        variant="ghost"
        className="w-full justify-start gap-3"
        onClick={logout}
        disabled={loading}
      >
        {loading
          ? <LoaderCircle className="size-4 animate-spin" />
          : <LogOut className="size-4" />}
        {loading ? "Signing out…" : "Sign out"}
      </Button>
      {error && (
        <p role="alert" className="px-3 pt-2 text-xs text-destructive">
          Unable to sign out. Please try again.
        </p>
      )}
    </div>
  );
}

export function DashboardNavigation() {
  const pathname = usePathname();
  const { platformAdmin, selectedMembership } = useClientContext();
  const isWorkspaceAdmin =
    !platformAdmin &&
    selectedMembership !== null &&
    selectedMembership.membership_id > 0 &&
    selectedMembership.role === "admin";
  const visibleNavigation = navigation.filter((item) => {
    if (item.href === "/platform" || item.href === "/control-room") return platformAdmin;
    if (item.href === "/team") return isWorkspaceAdmin;
    if (item.href === "/credentials") return platformAdmin || isWorkspaceAdmin;
    return true;
  });

  return (
    <div className="px-4 py-5">
      <nav className="space-y-1">
        {visibleNavigation.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors ${
                active
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              <Icon className="size-4" />
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-4 border-t border-border/60 pt-2">
        <LogoutButton />
      </div>
    </div>
  );
}


export function DashboardSidebar({
  fixed = false,
  footer,
}: {
  fixed?: boolean;
  footer?: React.ReactNode;
}) {
  return (
    <aside
      className={
        fixed
          ? "fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-border/60 bg-background/75 backdrop-blur-xl lg:flex"
          : "hidden w-64 shrink-0 flex-col border-r border-border/60 bg-card/40 lg:flex"
      }
    >
      <div className="flex h-16 shrink-0 items-center gap-3 border-b border-border/60 px-6">
        <div className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
          <Webhook className="size-5" />
        </div>
        <div className="min-w-0">
          <p className="font-semibold tracking-tight">HookRelay</p>
          <p className="text-xs text-muted-foreground">Delivery platform</p>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <DashboardNavigation />
      </div>
      {footer ? <div className="mt-auto shrink-0">{footer}</div> : null}
    </aside>
  );
}

export function MobileDashboardDrawer() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const { platformAdmin, selectedMembership } = useClientContext();
  const isWorkspaceAdmin =
    !platformAdmin &&
    selectedMembership !== null &&
    selectedMembership.membership_id > 0 &&
    selectedMembership.role === "admin";
  const visibleNavigation = navigation.filter((item) => {
    if (item.href === "/platform" || item.href === "/control-room") return platformAdmin;
    if (item.href === "/team") return isWorkspaceAdmin;
    if (item.href === "/credentials") return platformAdmin || isWorkspaceAdmin;
    return true;
  });

  return (
    <div className="lg:hidden">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              aria-label="Open navigation menu"
            />
          }
        >
          <Menu className="size-5" />
        </SheetTrigger>

        <SheetContent
          side="left"
          className="w-72 max-w-[85vw] gap-0 p-0"
        >
          <SheetHeader className="border-b pr-12">
            <SheetTitle>HookRelay</SheetTitle>
            <SheetDescription>
              Navigate your workspace
            </SheetDescription>
          </SheetHeader>

          <div className="px-4 py-5">
            <p className="mb-3 px-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Workspace
            </p>
            <WorkspaceSelector />

            <nav aria-label="Mobile dashboard navigation" className="space-y-1">
              {visibleNavigation.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setOpen(false)}
                    className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors ${
                      active
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    <Icon className="size-4" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
            <div className="mt-4 border-t border-border/60 pt-2">
              <LogoutButton onLoggedOut={() => setOpen(false)} />
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
