"use client";

import { usePathname, useRouter } from "next/navigation";
import { KeyRound, ShieldCheck, Sun, Users } from "lucide-react";

import { useClientContext } from "@/components/providers/client-provider";
import { DashboardSidebar } from "@/components/dashboard/dashboard-navigation";
import { DashboardHeader } from "@/components/dashboard/dashboard-header";
import { DashboardContent } from "@/components/dashboard/dashboard-content";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

const routes: Record<string, string> = {
  appearance: "/settings",
  credentials: "/settings/credentials",
  workspace: "/settings/workspace",
  platform: "/settings/platform",
};

export default function SettingsLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const router = useRouter();
  const { loading, platformAdmin, selectedMembership } = useClientContext();

  const isWorkspaceAdmin =
    !platformAdmin &&
    selectedMembership !== null &&
    selectedMembership.membership_id > 0 &&
    selectedMembership.role === "admin";

  const canManageWorkspace = platformAdmin || isWorkspaceAdmin;
  const activeTab =
    pathname === "/settings/credentials" ? "credentials" :
    pathname === "/settings/workspace" ? "workspace" :
    pathname === "/settings/platform" ? "platform" : "appearance";

  return (
    <div className="min-h-screen bg-muted/30">
      <DashboardSidebar fixed />
      <div className="min-w-0 lg:pl-64">
        <DashboardHeader
          title="Settings"
          description="Preferences and workspace configuration"
        />
        <DashboardContent>
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">Dashboard / Settings</p>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              Settings
            </h1>
            <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
              Manage your preferences and the configuration options available to your account.
            </p>
          </div>

          {loading ? (
            <p className="text-sm text-muted-foreground" aria-live="polite">
              Checking your workspace access…
            </p>
          ) : (
            <Tabs
              value={activeTab}
              onValueChange={(value) => {
                if (typeof value === "string" && routes[value]) {
                  router.push(routes[value]);
                }
              }}
              className="min-w-0 gap-5"
            >
              <TabsList
                aria-label="Settings categories"
                className="grid h-auto w-full grid-cols-2 gap-1 sm:grid-cols-3 md:flex md:flex-wrap md:justify-start"
              >
                <TabsTrigger value="appearance" className="gap-2 py-2.5">
                  <Sun className="size-4" />
                  Appearance
                </TabsTrigger>
                {(platformAdmin || isWorkspaceAdmin) && (
                  <TabsTrigger value="credentials" className="gap-2 py-2.5">
                    <KeyRound className="size-4" />
                    Credentials
                  </TabsTrigger>
                )}
                {canManageWorkspace && (
                  <TabsTrigger value="workspace" className="gap-2 py-2.5">
                    <Users className="size-4" />
                    Workspace &amp; Access
                  </TabsTrigger>
                )}
                {platformAdmin && (
                  <TabsTrigger value="platform" className="gap-2 py-2.5">
                    <ShieldCheck className="size-4" />
                    Platform
                  </TabsTrigger>
                )}
              </TabsList>
            </Tabs>
          )}

          <div className="min-w-0">
            {children}
          </div>
        </DashboardContent>
      </div>
    </div>
  );
}
