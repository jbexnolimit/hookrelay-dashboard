import type { ReactNode } from "react";

type DashboardContentProps = {
  children: ReactNode;
};

export function DashboardContent({ children }: DashboardContentProps) {
  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 p-4 sm:p-6 lg:p-8">
      {children}
    </div>
  );
}
