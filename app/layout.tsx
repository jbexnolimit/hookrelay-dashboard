import type { Metadata } from "next";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryProvider } from "@/components/providers/query-provider";
import { ClientProviderBoundary } from "@/components/providers/client-provider";
import { ThemeProvider } from "@/components/providers/theme-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "HookRelay Dashboard",
  description:
    "Monitor webhook events, deliveries, retries, and system activity.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <ThemeProvider>
          <QueryProvider>
            <ClientProviderBoundary>
              <TooltipProvider>{children}</TooltipProvider>
            </ClientProviderBoundary>
          </QueryProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
