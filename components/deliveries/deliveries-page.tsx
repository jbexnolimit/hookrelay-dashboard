"use client";
import axios from "axios";
import { queryKeys } from "@/lib/query-keys";
import { useClientContext } from "@/components/providers/client-provider";

import { DashboardNavigation, MobileDashboardDrawer } from "@/components/dashboard/dashboard-navigation";
import { ThemeToggle } from "@/components/shared/theme-toggle";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  RefreshCw,
  Search,
  Stethoscope,
  Webhook,
} from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  getDeliveries,
  getDelivery,
  getDeliveryAttempts,
  retryDelivery,
} from "@/lib/api";
import type { DeliveryAttempt } from "@/lib/api";

import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

const PAGE_SIZE = 10;

function retryErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const data = error.response?.data;

    if (status === 401) return "Your session has expired. Please sign in again.";
    if (!error.response) {
      return "Cannot reach HookRelay. Check that the dashboard and backend are running.";
    }

    if (typeof data === "string" && data.trim()) return data;

    if (data && typeof data === "object") {
      const fields = data as Record<string, unknown>;
      const detail = fields.detail;
      if (typeof detail === "string" && detail.trim()) return detail;

      const messages = Object.entries(fields)
        .map(([key, value]) => {
          const message = Array.isArray(value)
            ? value.filter((item) => typeof item === "string").join(", ")
            : typeof value === "string"
              ? value
              : "";
          return message ? `${key}: ${message}` : "";
        })
        .filter(Boolean);

      if (messages.length) return messages.join(" · ");
    }
  }

  return error instanceof Error && error.message
    ? error.message
    : "Could not queue the retry. Please try again.";
}

function formatCountdown(totalSeconds: number): string {
  const seconds = Math.max(0, totalSeconds);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;

  if (hours > 0) return `${hours}h ${minutes}m ${remainingSeconds}s`;
  if (minutes > 0) return `${minutes}m ${remainingSeconds}s`;
  return `${remainingSeconds}s`;
}

type DeliveryDiagnosis = {
  title: string;
  summary: string;
  checks: string[];
};

function diagnoseDelivery(
  status: string,
  httpStatus: number | null,
  error: string | null,
): DeliveryDiagnosis {
  const state = status.toLowerCase();
  const errorText = (error ?? "").toLowerCase();

  if (state === "delivered") {
    return {
      title: "Delivery succeeded",
      summary: "HookRelay recorded this delivery as successful.",
      checks: ["No action is needed unless the receiving system reports an issue."],
    };
  }

  if (state === "queued") {
    return {
      title: "Waiting to be processed",
      summary: "This delivery is queued; that alone does not indicate a failure.",
      checks: [
        "Check the next retry time, if one is scheduled.",
        "If it remains queued unexpectedly, review worker and queue health in Platform.",
      ],
    };
  }

  if (state === "processing") {
    return {
      title: "Delivery is in progress",
      summary: "The current status does not confirm that the attempt is stuck.",
      checks: [
        "Allow time for the request to finish.",
        "If it remains processing unusually long, check worker health and queue telemetry.",
      ],
    };
  }

  if (httpStatus === 401 || httpStatus === 403) {
    return {
      title: "Authentication or permission rejected",
      summary: `The destination returned HTTP ${httpStatus}. Its authentication or authorization rules may have rejected the request.`,
      checks: [
        "Verify the destination's expected authentication method and credentials.",
        "Check endpoint permissions and any IP allowlists.",
        "Confirm the receiver expects the headers HookRelay sends.",
      ],
    };
  }

  if (httpStatus === 404 || httpStatus === 410) {
    return {
      title: "Destination route may be unavailable",
      summary: `The destination returned HTTP ${httpStatus}, which can indicate a missing or retired route.`,
      checks: [
        "Verify the endpoint URL and path.",
        "Confirm the receiver's route is deployed and accepts this HTTP method.",
      ],
    };
  }

  if (httpStatus === 408 || httpStatus === 504) {
    return {
      title: "Request timed out",
      summary: `The latest recorded HTTP status is ${httpStatus}. The destination or an intermediary may not have responded in time.`,
      checks: [
        "Check destination latency and service health.",
        "Review response-time trends and any proxy or gateway timeout limits.",
      ],
    };
  }

  if (httpStatus === 409) {
    return {
      title: "Destination reported a conflict",
      summary: "HTTP 409 often means the request conflicts with the receiver's current state.",
      checks: [
        "Check the receiver's response details for the specific conflict.",
        "Verify idempotency and duplicate-event handling on the receiving side.",
      ],
    };
  }

  if ([413, 415, 422].includes(httpStatus ?? 0)) {
    return {
      title: "Destination rejected the request format",
      summary: `HTTP ${httpStatus} can indicate a payload-size, content-type, or validation problem.`,
      checks: [
        "Check the receiver's expected content type and payload schema.",
        "Review payload-size limits and required fields.",
      ],
    };
  }

  if (httpStatus === 429) {
    return {
      title: "Destination rate limit reached",
      summary: "The receiver returned HTTP 429, indicating that it is limiting requests.",
      checks: [
        "Check the receiver's rate-limit policy and response headers.",
        "Review retry timing and whether delivery volume should be reduced.",
      ],
    };
  }

  if (httpStatus !== null && httpStatus >= 500 && httpStatus <= 599) {
    return {
      title: "Destination or gateway returned a server error",
      summary: `The latest recorded response was HTTP ${httpStatus}. The receiver or an intermediary may be experiencing problems.`,
      checks: [
        "Check the receiving service and any proxy or gateway logs.",
        "Review the attempt timestamp and response time.",
        "Retry only when appropriate for the receiver and event.",
      ],
    };
  }

  if (httpStatus !== null && httpStatus >= 400 && httpStatus <= 499) {
    return {
      title: "Destination rejected the request",
      summary: `The receiver returned HTTP ${httpStatus}. Check its request requirements and response details.`,
      checks: [
        "Verify the endpoint configuration and expected request format.",
        "Review the attempt's response details for receiver-specific guidance.",
      ],
    };
  }

  if (
    /dns|resolve host|name resolution|connection refused|connection reset|connect timeout|timed? out|tls|ssl|certificate|network unreachable|no route to host/.test(errorText)
  ) {
    return {
      title: "Possible connection or transport issue",
      summary: "The recorded error resembles a network, DNS, or TLS problem; the exact cause is not confirmed.",
      checks: [
        "Verify the destination hostname resolves from the worker environment.",
        "Check network reachability, TLS certificates, and destination availability.",
        "Review worker logs around the attempt timestamp.",
      ],
    };
  }

  if (httpStatus === null) {
    return {
      title: "No HTTP response recorded",
      summary: "HookRelay has no HTTP status for the latest delivery result. The receiver may not have returned a response, or the failure may have occurred earlier.",
      checks: [
        "Review the attempt error and worker logs for connection details.",
        "Check DNS, network access, TLS, and destination availability.",
        "Confirm the endpoint URL is correct.",
      ],
    };
  }

  return {
    title: "Review the latest attempt",
    summary: "There is not enough evidence to identify a specific cause automatically.",
    checks: [
      "Review the HTTP status and attempt timestamp.",
      "Inspect the attempt details for receiver-specific clues.",
      "Check destination and worker logs before retrying.",
    ],
  };
}

function formatTimestamp(value: string | null) {
  if (!value) return "—";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function formatHttpStatus(status: number | null) {
  if (status == null) return "No HTTP response";

  const descriptions: Record<number, string> = {
    200: "OK",
    201: "Created",
    202: "Accepted",
    204: "No Content",
    301: "Moved Permanently",
    302: "Found",
    304: "Not Modified",
    400: "Bad Request",
    401: "Unauthorized",
    403: "Forbidden",
    404: "Not Found",
    408: "Request Timeout",
    409: "Conflict",
    410: "Gone",
    413: "Content Too Large",
    415: "Unsupported Media Type",
    422: "Unprocessable Content",
    429: "Too Many Requests",
    500: "Internal Server Error",
    501: "Not Implemented",
    502: "Bad Gateway",
    503: "Service Unavailable",
    504: "Gateway Timeout",
  }

  const description = descriptions[status]
  return description ? `${status} ${description}` : `${status} HTTP status`;
}

function StatusBadge({ status }: { status: string }) {
  const normalized = status.toLowerCase();

  const styles: Record<string, string> = {
    delivered: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300",
    failed: "border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300",
    processing: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300",
    queued: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300",
    pending: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300",
  };

  return (
    <Badge
      variant="outline"
      className={styles[normalized] ?? ""}
    >
      <span className="mr-1.5 size-1.5 rounded-full bg-current" />
      {status.charAt(0).toUpperCase() + status.slice(1)}
    </Badge>
  );
}

function AttemptResultBadge({ result }: { result: string }) {
  const normalized = result.toLowerCase();
  const success = normalized === "success";
  const failure = normalized === "failure";
  const label = success
    ? "Succeeded"
    : failure
      ? "Failed"
      : result.charAt(0).toUpperCase() + result.slice(1);
  const styles = success
    ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
    : failure
      ? "border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
      : "";

  return (
    <Badge variant="outline" className={styles}>
      <span className="mr-1.5 size-1.5 rounded-full bg-current" />
      {label}
    </Badge>
  );
}

export function DeliveriesPage() {
  const { selectedClientId, loading: workspaceLoading } = useClientContext();
  const queryClient = useQueryClient();
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedStatus = searchParams.get("status")?.toLowerCase();
  const validStatuses = [
    "all",
    "delivered",
    "queued",
    "pending",
    "processing",
    "failed",
  ];
  const statusFilter = validStatuses.includes(requestedStatus ?? "")
    ? requestedStatus!
    : "all";
  const requestedDiagnostic = searchParams.get("diagnostic")?.toLowerCase();
  const validDiagnostics = ["due_retry", "missing_retry_timestamp"];
  const diagnosticFilter = validDiagnostics.includes(requestedDiagnostic ?? "")
    ? requestedDiagnostic!
    : "all";
  const [search, setSearch] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedDeliveryId, setSelectedDeliveryId] = useState<number | null>(
    null,
  );
  const [diagnosticCopied, setDiagnosticCopied] = useState(false);
  const [retryConfirmationId, setRetryConfirmationId] = useState<number | null>(
    null,
  );
  const [clockNow, setClockNow] = useState(0);

  const deliveriesQuery = useQuery({
    queryKey: ["deliveries", selectedClientId],
    queryFn: getDeliveries,
    enabled: !workspaceLoading && selectedClientId !== null,
  });

  const selectedDeliveryQuery = useQuery({
    queryKey: ["delivery", selectedClientId, selectedDeliveryId],
    queryFn: () => getDelivery(selectedDeliveryId!),
    enabled: !workspaceLoading && selectedClientId !== null && selectedDeliveryId !== null,
  });

  const deliveryAttemptsQuery = useQuery({
    queryKey: ["delivery-attempts", selectedClientId, selectedDeliveryId],
    queryFn: () => getDeliveryAttempts(selectedDeliveryId!),
    enabled: !workspaceLoading && selectedClientId !== null && selectedDeliveryId !== null,
  });

  const selectedDeliveryStatus = selectedDeliveryQuery.data?.status;
  const selectedNextRetryAt = selectedDeliveryQuery.data?.next_retry_at;

  useEffect(() => {
    if (
      selectedDeliveryStatus?.toLowerCase() !== "queued" ||
      !selectedNextRetryAt
    ) {
      return;
    }

    const interval = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [selectedDeliveryStatus, selectedNextRetryAt]);

  useEffect(() => {
    if (diagnosticFilter !== "due_retry") {
      return;
    }

    const interval = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [diagnosticFilter]);

  const retryMutation = useMutation({
    mutationFn: ({
      deliveryId,
      clientId,
    }: {
      deliveryId: number;
      clientId: string | null;
    }) => {
      if (!clientId) {
        throw new Error("Select a workspace before retrying this delivery.");
      }
      return retryDelivery(deliveryId, clientId);
    },
    onSuccess: async (result, variables) => {
      const { deliveryId, clientId } = variables;
      if (!clientId) return;

      queryClient.setQueryData(["delivery", clientId, deliveryId], result.delivery);

      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["delivery-attempts", clientId, deliveryId],
        }),
        queryClient.invalidateQueries({ queryKey: ["deliveries", clientId] }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.endpointDeliveryCounts(clientId),
        }),
        queryClient.invalidateQueries({ queryKey: ["analytics-summary", clientId] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.deliveryActivityPrefix(clientId) }),
      ]);
    },
  });

  const deliveries = useMemo(
    () => deliveriesQuery.data ?? [],
    [deliveriesQuery.data],
  );

  const filteredDeliveries = useMemo(() => {
    const term = search.trim().toLowerCase();
    const now = clockNow;

    return deliveries.filter((delivery) => {
      const matchesStatus =
        statusFilter === "all" ||
        delivery.status.toLowerCase() === statusFilter;

      const retryTimestamp = delivery.next_retry_at
        ? Date.parse(delivery.next_retry_at)
        : Number.NaN;

      const matchesDiagnostic =
        diagnosticFilter === "all" ||
        (diagnosticFilter === "due_retry" &&
          delivery.status.toLowerCase() === "queued" &&
          Number.isFinite(retryTimestamp) &&
          retryTimestamp <= now) ||
        (diagnosticFilter === "missing_retry_timestamp" &&
          delivery.status.toLowerCase() === "queued" &&
          delivery.next_retry_at === null);

      const matchesSearch =
        !term ||
        String(delivery.id).includes(term) ||
        delivery.event_type.toLowerCase().includes(term) ||
        delivery.endpoint_name.toLowerCase().includes(term) ||
        delivery.endpoint_slug.toLowerCase().includes(term) ||
        String(delivery.event).includes(term);

      return matchesStatus && matchesDiagnostic && matchesSearch;
    });
  }, [deliveries, search, statusFilter, diagnosticFilter, clockNow]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredDeliveries.length / PAGE_SIZE),
  );

  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * PAGE_SIZE;
  const visibleDeliveries = filteredDeliveries.slice(
    startIndex,
    startIndex + PAGE_SIZE,
  );

  const delivery = selectedDeliveryQuery.data;
  const diagnosis = delivery
    ? diagnoseDelivery(
        delivery.status,
        delivery.last_http_status,
        delivery.last_error,
      )
    : null;

  async function copyDiagnosticSummary() {
    if (!delivery || !diagnosis) return;

    const summary = [
      `HookRelay delivery #${delivery.id}`,
      `Status: ${delivery.status}`,
      `Endpoint: ${delivery.endpoint_name} (${delivery.endpoint_slug})`,
      `Event: ${delivery.event_type} (#${delivery.event})`,
      `Attempts: ${delivery.attempt_count} / ${delivery.max_attempts}`,
      `HTTP status: ${formatHttpStatus(delivery.last_http_status)}`,
      `Created: ${formatTimestamp(delivery.created_at)}`,
      `Last attempt: ${formatTimestamp(delivery.last_attempt_at)}`,
      `Diagnosis: ${diagnosis.title}`,
      diagnosis.summary,
      "Suggested checks:",
      ...diagnosis.checks.map((check) => `- ${check}`),
    ].join("\n");

    try {
      await navigator.clipboard.writeText(summary);
      setDiagnosticCopied(true);
    } catch {
      setDiagnosticCopied(false);
    }
  }

  return (
    <div className="min-h-screen bg-muted/30">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-border/60 bg-background/75 backdrop-blur-xl lg:flex">
        <div className="flex h-16 items-center gap-3 px-6">
          <div className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Webhook className="size-5" />
          </div>
          <div>
            <p className="font-semibold tracking-tight">HookRelay</p>
            <p className="text-xs text-muted-foreground">Delivery platform</p>
          </div>
        </div>

        <Separator />

        <DashboardNavigation />

        <div className="mt-auto border-t px-6 py-4">
          <p className="text-xs text-muted-foreground">
            Webhook delivery management
          </p>
        </div>
      </aside>

      <main className="min-h-screen lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-border/60 bg-background/70 px-4 shadow-sm backdrop-blur-xl supports-[backdrop-filter]:bg-background/55 sm:px-6 lg:px-8">
          <MobileDashboardDrawer />
          <div>
            <p className="text-sm font-medium">HookRelay</p>
            <p className="text-xs text-muted-foreground">
              Delivery management
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Badge variant="outline">
              {deliveriesQuery.isError ? "Connection issue" : "Deliveries"}
            </Badge>
            <ThemeToggle />
          </div>
        </header>

        <div className="mx-auto w-full max-w-[1600px] space-y-6 p-4 sm:p-6 lg:p-8">
          <div>
            <p className="text-sm text-muted-foreground">
              Overview / Deliveries
            </p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              Deliveries
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Search webhook deliveries, inspect attempts, and retry failures.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[
              {
                label: "Total",
                value: deliveries.length,
              },
              {
                label: "Delivered",
                value: deliveries.filter(
                  (item) => item.status.toLowerCase() === "delivered",
                ).length,
              },
              {
                label: "Processing / queued",
                value: deliveries.filter((item) =>
                  ["processing", "queued", "pending"].includes(
                    item.status.toLowerCase(),
                  ),
                ).length,
              },
              {
                label: "Failed",
                value: deliveries.filter(
                  (item) => item.status.toLowerCase() === "failed",
                ).length,
              },
            ].map((metric) => (
              <Card key={metric.label} className="gap-2 py-4">
                <CardHeader className="pb-0">
                  <CardDescription>{metric.label}</CardDescription>
                  <CardTitle className="text-2xl">
                    {deliveriesQuery.isPending ? (
                      <Skeleton className="h-7 w-20" />
                    ) : (
                      metric.value
                    )}
                  </CardTitle>
                </CardHeader>
              </Card>
            ))}
          </div>

          <Card className="gap-0 py-0">
            <CardHeader className="border-b py-5">
              <CardTitle>All deliveries</CardTitle>
              <CardDescription>
                Select a row to inspect delivery details and attempt history.
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-4 p-4 sm:p-5">
              <div className="flex flex-col gap-3 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(event) => {
                      setSearch(event.target.value);
                      setCurrentPage(1);
                    }}
                    placeholder="Search ID, event, or endpoint..."
                    className="pl-9"
                  />
                </div>

                <select
                  aria-label="Filter deliveries by status"
                  value={statusFilter}
                  onChange={(event) => {
                    const nextStatus = event.target.value;
                    const params = new URLSearchParams(searchParams.toString());

                    if (nextStatus === "all") {
                      params.delete("status");
                    } else {
                      params.set("status", nextStatus);
                    }

                    const query = params.toString();
                    router.replace(
                      query ? `/deliveries?${query}` : "/deliveries",
                      { scroll: false },
                    );
                    setCurrentPage(1);
                  }}
                  className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="all">All statuses</option>
                  <option value="delivered">Delivered</option>
                  <option value="queued">Queued</option>
                  <option value="pending">Pending</option>
                  <option value="processing">Processing</option>
                  <option value="failed">Failed</option>
                </select>

                <select
                  aria-label="Filter deliveries by diagnostic"
                  value={diagnosticFilter}
                  onChange={(event) => {
                    const nextDiagnostic = event.target.value;
                    const params = new URLSearchParams(searchParams.toString());

                    if (nextDiagnostic === "all") {
                      params.delete("diagnostic");
                    } else {
                      params.set("diagnostic", nextDiagnostic);
                    }

                    const query = params.toString();
                    router.replace(
                      query ? `/deliveries?${query}` : "/deliveries",
                      { scroll: false },
                    );
                    setCurrentPage(1);
                  }}
                  className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="all">All diagnostics</option>
                  <option value="due_retry">Due for retry</option>
                  <option value="missing_retry_timestamp">
                    Missing retry timestamp
                  </option>
                </select>
              </div>

              {deliveriesQuery.isPending ? (
                <div
                  className="space-y-4 py-4"
                  role="status"
                  aria-label="Loading deliveries"
                >
                  {Array.from({ length: 5 }, (_, index) => (
                    <div
                      key={index}
                      className="flex items-center gap-4 border-b pb-4 last:border-0"
                    >
                      <Skeleton className="h-4 w-20 shrink-0" />
                      <Skeleton className="h-4 flex-1" />
                      <Skeleton className="hidden h-4 w-28 sm:block" />
                      <Skeleton className="h-6 w-20 rounded-full" />
                    </div>
                  ))}
                </div>
              ) : deliveriesQuery.isError ? (
                <div className="space-y-3 py-10 text-center">
                  <p className="text-sm text-destructive">
                    Could not load deliveries. Check that the backend is
                    running, then try again.
                  </p>
                  <button
                    type="button"
                    onClick={() => void deliveriesQuery.refetch()}
                    className="text-sm font-medium underline underline-offset-4"
                  >
                    Try again
                  </button>
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto rounded-xl border border-border/50 bg-background/25">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-border/50 bg-muted/35 text-[11px] tracking-wide text-muted-foreground">
                          <th className="px-3 py-3 font-medium">Delivery</th>
                          <th className="px-3 py-3 font-medium">Event</th>
                          <th className="px-3 py-3 font-medium">Endpoint</th>
                          <th className="px-3 py-3 font-medium">Status</th>
                          <th className="px-3 py-3 font-medium">Attempts</th>
                          <th className="px-3 py-3 font-medium">HTTP</th>
                          <th className="px-3 py-3 font-medium">Created</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleDeliveries.map((item) => (
                          <tr
                            key={item.id}
                            tabIndex={0}
                            onClick={() => {
                              setSelectedDeliveryId(item.id);
                              setRetryConfirmationId(null);
                              retryMutation.reset();
                            }}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                setSelectedDeliveryId(item.id);
                                setRetryConfirmationId(null);
                                retryMutation.reset();
                              }
                            }}
                            className="cursor-pointer border-b border-border/40 transition-colors hover:bg-primary/[0.035] focus-visible:bg-primary/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40"
                          >
                            <td className="px-3 py-4 font-medium">
                              #{item.id}
                            </td>
                            <td className="max-w-48 px-3 py-4">
                              <p className="truncate font-medium">
                                {item.event_type}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                Event #{item.event}
                              </p>
                            </td>
                            <td className="max-w-48 px-3 py-4">
                              <p className="truncate">{item.endpoint_name}</p>
                              <p className="truncate text-xs text-muted-foreground">
                                {item.endpoint_slug}
                              </p>
                            </td>
                            <td className="px-3 py-4">
                              <StatusBadge status={item.status} />
                            </td>
                            <td className="px-3 py-4 tabular-nums">
                              {item.attempt_count} / {item.max_attempts}
                            </td>
                            <td className="px-3 py-4 tabular-nums">
                              {item.last_http_status ?? "—"}
                            </td>
                            <td className="px-3 py-4 text-muted-foreground">
                              {formatTimestamp(item.created_at)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {filteredDeliveries.length === 0 && (
                    <p className="py-12 text-center text-sm text-muted-foreground">
                      No deliveries match your search and filters.
                    </p>
                  )}

                  <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-muted-foreground">
                      {filteredDeliveries.length === 0
                        ? "No results"
                        : `Showing ${startIndex + 1}–${Math.min(
                            startIndex + PAGE_SIZE,
                            filteredDeliveries.length,
                          )} of ${filteredDeliveries.length} deliveries`}
                    </p>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label="Previous page"
                        disabled={safePage <= 1}
                        onClick={() =>
                          setCurrentPage((page) => Math.max(1, page - 1))
                        }
                        className="inline-flex h-8 items-center gap-1 rounded-md border px-2 text-sm disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <ChevronLeft className="size-4" />
                        Previous
                      </button>
                      <span className="text-xs text-muted-foreground">
                        Page {safePage} of {totalPages}
                      </span>
                      <button
                        type="button"
                        aria-label="Next page"
                        disabled={safePage >= totalPages}
                        onClick={() =>
                          setCurrentPage((page) =>
                            Math.min(totalPages, page + 1),
                          )
                        }
                        className="inline-flex h-8 items-center gap-1 rounded-md border px-2 text-sm disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Next
                        <ChevronRight className="size-4" />
                      </button>
                    </div>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </div>
      </main>

      <Sheet
        open={selectedDeliveryId !== null}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedDeliveryId(null);
            setRetryConfirmationId(null);
            retryMutation.reset();
          }
        }}
      >
        <SheetContent className="w-full gap-0 overflow-y-auto p-0 sm:max-w-xl">
          <SheetHeader className="border-b px-6 py-5">
            <SheetTitle>Delivery #{selectedDeliveryId ?? ""}</SheetTitle>
            <SheetDescription>
              Delivery metadata, retry controls, and webhook attempt history.
            </SheetDescription>
          </SheetHeader>

          {selectedDeliveryQuery.isPending ? (
            <div
              className="space-y-5 px-6 py-8"
              role="status"
              aria-label="Loading delivery details"
            >
              <Skeleton className="h-5 w-40" />
              <div className="grid gap-4 sm:grid-cols-2">
                {Array.from({ length: 4 }, (_, index) => (
                  <div key={index} className="space-y-2">
                    <Skeleton className="h-3 w-20" />
                    <Skeleton className="h-5 w-32" />
                  </div>
                ))}
              </div>
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : selectedDeliveryQuery.isError || !delivery ? (
            <div className="space-y-3 px-6 py-8">
              <p className="text-sm text-destructive">
                Could not load delivery details.
              </p>
              <button
                type="button"
                onClick={() => void selectedDeliveryQuery.refetch()}
                className="text-sm font-medium underline underline-offset-4"
              >
                Try again
              </button>
            </div>
          ) : (
            <div className="space-y-6 px-6 py-6">
              <section className="space-y-4">
                <h3 className="text-sm font-semibold">Delivery overview</h3>

                <div className="grid grid-cols-2 gap-x-4 gap-y-5 text-sm">
                  <div>
                    <p className="text-xs text-muted-foreground">Status</p>
                    <div className="mt-1">
                      <StatusBadge status={delivery.status} />
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">HTTP status</p>
                    <p className="mt-1 font-medium">
                      {delivery.last_http_status ?? "—"}
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">Event type</p>
                    <p className="mt-1 break-words font-medium">
                      {delivery.event_type}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Event #{delivery.event}
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">Endpoint</p>
                    <p className="mt-1 break-words font-medium">
                      {delivery.endpoint_name}
                    </p>
                    <p className="break-words text-xs text-muted-foreground">
                      {delivery.endpoint_slug}
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">Attempts</p>
                    <p className="mt-1 font-medium tabular-nums">
                      {delivery.attempt_count} / {delivery.max_attempts}
                    </p>
                    <div
                      className="mt-2 h-2 overflow-hidden rounded-full bg-muted"
                      role="progressbar"
                      aria-label="Automatic delivery attempts used"
                      aria-valuemin={0}
                      aria-valuemax={Math.max(1, delivery.max_attempts)}
                      aria-valuenow={Math.min(
                        delivery.attempt_count,
                        Math.max(1, delivery.max_attempts),
                      )}
                    >
                      <div
                        className={`h-full rounded-full transition-all ${
                          delivery.attempt_count >= delivery.max_attempts
                            ? "bg-destructive"
                            : "bg-primary"
                        }`}
                        style={{
                          width: `${Math.min(
                            100,
                            Math.max(
                              0,
                              (delivery.attempt_count /
                                Math.max(1, delivery.max_attempts)) *
                                100,
                            ),
                          )}%`,
                        }}
                      />
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Automatic attempt limit
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Created</p>
                    <p className="mt-1">{formatTimestamp(delivery.created_at)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Last attempt</p>
                    <p className="mt-1">
                      {formatTimestamp(delivery.last_attempt_at)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Delivered</p>
                    <p className="mt-1">
                      {formatTimestamp(delivery.delivered_at)}
                    </p>
                  </div>
                </div>

                {delivery.status.toLowerCase() === "queued" && (
                  <div className="rounded-lg border px-4 py-3 text-sm">
                    <p className="font-medium">Waiting for delivery</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {delivery.next_retry_at
                        ? clockNow === 0
                          ? `Next automatic retry scheduled for ${formatTimestamp(delivery.next_retry_at)}.`
                          : Date.parse(delivery.next_retry_at) > clockNow
                            ? `Next automatic retry in ${formatCountdown(
                                Math.ceil(
                                  (Date.parse(delivery.next_retry_at) -
                                    clockNow) /
                                    1000,
                                ),
                              )}. Scheduled for ${formatTimestamp(delivery.next_retry_at)}.`
                            : `Retry time reached (${formatTimestamp(delivery.next_retry_at)}). Waiting for the scheduler or worker to process it.`
                        : "This delivery is queued and waiting to be processed."}
                    </p>
                  </div>
                )}

                {delivery.status.toLowerCase() === "processing" && (
                  <div className="rounded-lg border px-4 py-3 text-sm">
                    <p className="font-medium">Delivery in progress</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      An attempt is currently being processed.
                    </p>
                  </div>
                )}

                {delivery.status.toLowerCase() === "failed" && (
                  <div className="space-y-3 rounded-lg border p-4">
                    <div>
                      <h4 className="text-sm font-semibold">Manual retry</h4>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {delivery.attempt_count >= delivery.max_attempts
                          ? `Retry limit reached (${delivery.attempt_count} / ${delivery.max_attempts}). This delivery cannot be retried manually.`
                          : "Automatic retries have stopped. You can queue another attempt manually. Make sure the receiver can safely handle a repeated event."}
                      </p>
                    </div>

                    {retryConfirmationId === delivery.id ? (
                      <div className="space-y-3 rounded-lg bg-muted/60 p-3">
                        <p className="text-sm font-medium">
                          Queue a new attempt for delivery #{delivery.id}?
                        </p>
                        <p className="text-xs text-muted-foreground">
                          This sends the delivery back for processing. Make sure
                          the receiver can safely handle a repeated event.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={
                              !selectedClientId ||
                              retryMutation.isPending ||
                              delivery.attempt_count >= delivery.max_attempts
                            }
                            onClick={() => {
                              if (
                                !selectedClientId ||
                                retryMutation.isPending ||
                                delivery.attempt_count >= delivery.max_attempts
                              ) {
                                return;
                              }
                              retryMutation.mutate({
                                deliveryId: delivery.id,
                                clientId: selectedClientId,
                              });
                              setRetryConfirmationId(null);
                            }}
                            className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`size-4 ${
                                retryMutation.isPending ? "animate-spin" : ""
                              }`}
                            />
                            Confirm retry
                          </button>
                          <button
                            type="button"
                            disabled={retryMutation.isPending}
                            onClick={() => setRetryConfirmationId(null)}
                            className="rounded-md border px-4 py-2 text-sm font-medium disabled:opacity-50"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={
                          !selectedClientId ||
                          retryMutation.isPending ||
                          delivery.attempt_count >= delivery.max_attempts
                        }
                        onClick={() => setRetryConfirmationId(delivery.id)}
                        className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`size-4 ${
                            retryMutation.isPending ? "animate-spin" : ""
                          }`}
                        />
                        {delivery.attempt_count >= delivery.max_attempts
                          ? "Retry limit reached"
                          : "Retry delivery"}
                      </button>
                    )}

                    {retryMutation.isSuccess &&
                      retryMutation.variables?.deliveryId === delivery.id && (
                        <p className="text-sm text-emerald-700" role="status">
                          {retryMutation.data.message}
                        </p>
                      )}

                    {retryMutation.isError &&
                      retryMutation.variables?.deliveryId === delivery.id && (
                        <p className="text-sm text-destructive" role="alert">
                          {retryErrorMessage(retryMutation.error)}
                        </p>
                      )}
                  </div>
                )}

                {delivery.last_error && (
                  <div className="break-words rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                    <p className="font-semibold">Latest error</p>
                    <p className="mt-1 whitespace-pre-wrap">
                      {delivery.last_error}
                    </p>
                  </div>
                )}
                {diagnosis && (
                  <section className="space-y-3 rounded-xl border bg-card p-4">
                    <div className="flex items-start gap-3">
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
                        <Stethoscope className="size-4 text-muted-foreground" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-semibold">Delivery Doctor</h3>
                          <span className="text-xs text-muted-foreground">
                            Rule-based guidance
                          </span>
                        </div>
                        <p className="mt-2 text-sm font-medium">{diagnosis.title}</p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {diagnosis.summary}
                        </p>
                      </div>
                    </div>

                    <details className="group rounded-lg border px-3 py-2">
                      <summary className="cursor-pointer text-sm font-medium">
                        Suggested checks ({diagnosis.checks.length})
                      </summary>
                      <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
                        {diagnosis.checks.map((check) => (
                          <li key={check}>{check}</li>
                        ))}
                      </ul>
                    </details>

                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => void copyDiagnosticSummary()}
                        className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-xs font-medium transition-colors hover:bg-muted"
                      >
                        {diagnosticCopied ? (
                          <Check className="size-3.5" />
                        ) : (
                          <Copy className="size-3.5" />
                        )}
                        {diagnosticCopied ? "Summary copied" : "Copy diagnostic summary"}
                      </button>
                      <p className="text-xs text-muted-foreground">
                        Copies metadata and guidance only, not raw errors or response bodies.
                      </p>
                    </div>
                    {!diagnosticCopied && (
                      <p className="sr-only" role="status" aria-live="polite">
                        Diagnostic summary has not been copied.
                      </p>
                    )}
                  </section>
                )}
              </section>

              <Separator />

              <section className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold">Attempt history</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Individual attempts and their responses.
                  </p>
                </div>

                {deliveryAttemptsQuery.isPending ? (
                  <div
                    className="space-y-3"
                    role="status"
                    aria-label="Loading attempt history"
                  >
                    {Array.from({ length: 2 }, (_, index) => (
                      <div
                        key={index}
                        className="space-y-3 rounded-xl border p-4"
                      >
                        <Skeleton className="h-4 w-36" />
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-12 w-full" />
                      </div>
                    ))}
                  </div>
                ) : deliveryAttemptsQuery.isError ? (
                  <div className="space-y-2">
                    <p className="text-sm text-destructive">
                      Could not load attempt history.
                    </p>
                    <button
                      type="button"
                      onClick={() => void deliveryAttemptsQuery.refetch()}
                      className="text-sm font-medium underline underline-offset-4"
                    >
                      Try again
                    </button>
                  </div>
                ) : !deliveryAttemptsQuery.data?.length ? (
                  <p className="rounded-md border p-4 text-sm text-muted-foreground">
                    No attempts recorded for this delivery yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {deliveryAttemptsQuery.data.map(
                      (attempt: DeliveryAttempt) => (
                        <article
                          key={attempt.id}
                          className="space-y-3 rounded-xl border p-4"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p className="text-sm font-semibold">
                                Attempt {attempt.attempt_number}
                              </p>
                              <p className="mt-1 text-xs text-muted-foreground">
                                {formatTimestamp(attempt.attempted_at)}
                              </p>
                            </div>
                            <AttemptResultBadge result={attempt.result} />
                          </div>

                          <div className="grid grid-cols-2 gap-3 text-sm">
                            <div>
                              <p className="text-xs text-muted-foreground">
                                HTTP status
                              </p>
                              <p className="mt-1">
                                {formatHttpStatus(attempt.http_status_code)}
                              </p>
                            </div>
                            <div>
                              <p className="text-xs text-muted-foreground">
                                Response time
                              </p>
                              <p className="mt-1">
                                {attempt.response_time_ms == null
                                  ? "—"
                                  : `${attempt.response_time_ms} ms`}
                              </p>
                            </div>
                          </div>

                          {attempt.error_message && (
                            <div className="break-words rounded-md bg-muted p-3 text-xs">
                              <p className="font-medium">Error</p>
                              <p className="mt-1 whitespace-pre-wrap">
                                {attempt.error_message}
                              </p>
                            </div>
                          )}

                          {attempt.response_body && (
                            <details className="text-xs">
                              <summary className="cursor-pointer font-medium">
                                Response body
                              </summary>
                              <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3">
                                {attempt.response_body}
                              </pre>
                            </details>
                          )}
                        </article>
                      ),
                    )}
                  </div>
                )}
              </section>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
