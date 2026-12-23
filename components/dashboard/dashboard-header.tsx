"use client";

import type { ReactNode } from "react";
import { MobileDashboardDrawer, WorkspaceSelector } from "@/components/dashboard/dashboard-navigation";
import { ThemeToggle } from "@/components/shared/theme-toggle";

type DashboardHeaderProps = {
  title: string;
  description?: string;
  actions?: ReactNode;
};

export function DashboardHeader({
  title,
  description,
  actions,
}: DashboardHeaderProps) {
  return (
    <header className="sticky top-0 z-20 flex h-16 min-w-0 items-center justify-between gap-3 border-b border-border/60 bg-background/80 px-4 shadow-sm backdrop-blur-xl sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <MobileDashboardDrawer />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold tracking-tight">{title}</p>
          {description ? (
            <p className="hidden truncate text-xs text-muted-foreground sm:block">
              {description}
            </p>
          ) : null}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-3">
        <div className="hidden md:block">
          <WorkspaceSelector compact />
        </div>
        {actions}
        <ThemeToggle />
      </div>
    </header>
  );
}
