"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import axios from "axios";
import {
  Activity,
  AlertTriangle,
  Clock3,
  CircleCheck,
  RefreshCw,
  Server,
  Workflow,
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
import { api } from "@/lib/api/client";
import { isHealthSnapshotStale } from "@/lib/control-room-health";

type Health = {
  generated_at: string;
  all_time: {
    deliveries: {
      total: number;
      queued: number;
      processing: number;
      delivered: number;
      failed: number;
      terminal_success_rate_percent: number | null;
    };
  };
  activity_24h: {
    events_created: number;
    deliveries_created: number;
    attempts: {
      total: number;
      successful: number;
      failed: number;
      average_response_time_ms: number | null;
    };
  };
  queue: {
    deliveries: {
      queued_total: number;
      due_for_retry: number;
      scheduled_for_future: number;
      missing_retry_timestamp: number;
      oldest_queued_age_seconds: number | null;
      stale_processing_candidates: number;
      stale_threshold_seconds: number;
    };
    outbox: {
      pending: number;
      due_for_publish: number;
      scheduled_for_future: number;
      oldest_pending_age_seconds: number | null;
    };
  };
  infrastructure: {
    worker_status: string;
    known_worker_instances: number;
    active_worker_instances: number;
    heartbeat_timeout_seconds: number;
    kafka_status: string;
    consumer_lag: number | null;
    assigned_partitions: number | null;
    kafka_metrics_at: string | null;
  };
};

function number(value: number | null | undefined): string {
  return value == null ? "—" : new Intl.NumberFormat().format(value);
}

function age(seconds: number | null): string {
  if (seconds == null) return "None";
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) {
    return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
  }
  return `${Math.floor(seconds / 86400)}d ${Math.floor((seconds % 86400) / 3600)}h`;
}

function dateTime(value: string | null | undefined): string {
  if (!value) return "Unavailable";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "Unknown" : parsed.toLocaleString();
}

function healthMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    if (error.response?.status === 401) return "Your session expired. Sign in again.";
    if (error.response?.status === 403) return "Platform Super Admin permission is required.";
    if (!error.response) return "Cannot reach HookRelay. Check that the dashboard and backend are running.";
  }
  return "Could not load operational health. Please try again.";
}

function Metric({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <Card>
      <CardContent className="pt-4">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="mt-1 break-words text-2xl font-semibold">{value}</p>
        {detail && <p className="mt-1 text-xs text-muted-foreground">{detail}</p>}
      </CardContent>
    </Card>
  );
}

function TelemetryStatus({
  label,
  value,
  detail,
  stale = false,
}: {
  label: string;
  value: string;
  detail?: string;
  stale?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/60 py-3 last:border-0">
      <div>
        <p className="text-sm font-medium">{label}</p>
        {detail && <p className="mt-1 text-xs text-muted-foreground">{detail}</p>}
      </div>
      <Badge
        variant="outline"
        className={stale ? "text-amber-600" : value.toLowerCase() === "healthy" ? "text-emerald-600" : ""}
      >
        {value}
      </Badge>
    </div>
  );
}

type OperationalSignal = {
  id: string;
  severity: "critical" | "warning" | "info";
  title: string;
  detail: string;
  value: string;
  actionHref?: string;
  actionLabel?: string;
};

function buildOperationalSignals(
  health: Health,
  snapshotStale: boolean,
  kafkaMetricsStale: boolean,
  workerStatus: string,
  kafkaStatus: string,
): OperationalSignal[] {
  const signals: OperationalSignal[] = [];
  const { deliveries, outbox } = health.queue;
  const failedAttempts = health.activity_24h.attempts.failed;

  if (snapshotStale) {
    signals.push({
      id: "stale-health-snapshot",
      severity: "warning",
      title: "Health snapshot is stale or unverified",
      detail: `The snapshot timestamp is missing, invalid, or older than 60 seconds. Reported snapshot time: ${dateTime(health.generated_at)}. Refresh health data before relying on its aggregate counts.`,
      value: "Stale",
    });
  }

  if (workerStatus !== "healthy") {
    const critical = ["unhealthy", "offline"].includes(workerStatus.toLowerCase());
    signals.push({
      id: "worker-status",
      severity: critical ? "critical" : "warning",
      title: critical ? "Worker health needs attention" : "Worker health is not confirmed",
      detail: `${health.infrastructure.active_worker_instances} active of ${health.infrastructure.known_worker_instances} known worker instances. Reported status: ${workerStatus}.`,
      value: workerStatus,
      actionHref: "#worker-kafka-diagnostics",
      actionLabel: "View diagnostics",
    });
  }

  if (kafkaStatus !== "healthy") {
    const critical = ["unavailable", "unhealthy"].includes(kafkaStatus.toLowerCase());
    signals.push({
      id: "kafka-status",
      severity: critical ? "critical" : "warning",
      title: critical ? "Kafka is unavailable or unhealthy" : "Kafka telemetry needs attention",
      detail: kafkaMetricsStale
        ? "Kafka metrics are missing or older than the configured freshness window."
        : `Reported Kafka status: ${kafkaStatus}.`,
      value: kafkaStatus,
      actionHref: "#worker-kafka-diagnostics",
      actionLabel: "View diagnostics",
    });
  }

  if (deliveries.stale_processing_candidates > 0) {
    signals.push({
      id: "stale-processing",
      severity: "warning",
      title: "Stale-processing candidates detected",
      detail: "These deliveries exceeded the configured processing threshold; this is a diagnostic signal, not proof they are permanently stuck. The processing view includes all processing deliveries, not only stale candidates.",
      value: number(deliveries.stale_processing_candidates),
      actionHref: "/deliveries?status=processing",
      actionLabel: "Review processing deliveries",
    });
  }

  if (deliveries.due_for_retry > 0) {
    signals.push({
      id: "due-retries",
      severity: "warning",
      title: "Deliveries are due for retry",
      detail: "Check worker activity and retry progress if this count persists. The link filters the selected workspace; this count is platform-wide.",
      value: number(deliveries.due_for_retry),
      actionHref: "/deliveries?diagnostic=due_retry",
      actionLabel: "Inspect selected workspace",
    });
  }

  if (deliveries.missing_retry_timestamp > 0) {
    signals.push({
      id: "missing-retry-time",
      severity: "warning",
      title: "Queued deliveries have no retry timestamp",
      detail: "Review these records to determine why their retry schedule is missing. The link filters the selected workspace; this count is platform-wide.",
      value: number(deliveries.missing_retry_timestamp),
      actionHref: "/deliveries?diagnostic=missing_retry_timestamp",
      actionLabel: "Inspect selected workspace",
    });
  }

  if (outbox.due_for_publish > 0) {
    signals.push({
      id: "outbox-due",
      severity: "warning",
      title: "Outbox messages are due for publishing",
      detail: "Check publisher and worker health if messages remain due.",
      value: number(outbox.due_for_publish),
    });
  } else if (outbox.pending > 0) {
    signals.push({
      id: "outbox-pending",
      severity: "info",
      title: "Outbox messages are pending",
      detail: "Pending messages are not necessarily overdue; check the due-for-publish count and oldest pending age.",
      value: number(outbox.pending),
    });
  }

  if (failedAttempts > 0) {
    signals.push({
      id: "recent-failures",
      severity: "info",
      title: "Failed delivery attempts in the last 24 hours",
      detail: "This is a platform-wide activity count, not a count of currently failed deliveries. Use the selected workspace's delivery list to inspect individual errors and attempt history.",
      value: number(failedAttempts),
      actionHref: "/deliveries?status=failed",
      actionLabel: "Inspect selected workspace",
    });
  }

  const severityOrder = { critical: 0, warning: 1, info: 2 };
  return signals.sort(
    (a, b) => severityOrder[a.severity] - severityOrder[b.severity],
  );
}

export function ControlRoomPage() {
  const router = useRouter();
  const { platformAdmin, loading: accessLoading } = useClientContext();
  const [health, setHealth] = useState<Health | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [telemetryAgeSeconds, setTelemetryAgeSeconds] = useState<number | null>(null);
  const healthRequestInFlight = useRef(false);
  const healthRequestSequence = useRef(0);
  const healthRequestController = useRef<AbortController | null>(null);

  const loadHealth = useCallback(async () => {
    if (accessLoading || !platformAdmin || healthRequestInFlight.current) return;

    const requestId = ++healthRequestSequence.current;
    const signal = healthRequestController.current?.signal;
    healthRequestInFlight.current = true;
    setLoading(true);
    setError("");
    try {
      const response = await api.get<Health>(
        "/platform/health/?page=1&page_size=1",
        { signal },
      );
      if (signal?.aborted || requestId !== healthRequestSequence.current) return;

      setHealth(response.data);
      setLastCheckedAt(new Date().toISOString());

      const metricsAt = response.data.infrastructure.kafka_metrics_at
        ? new Date(response.data.infrastructure.kafka_metrics_at).getTime()
        : null;
      setTelemetryAgeSeconds(
        metricsAt == null || Number.isNaN(metricsAt)
          ? null
          : Math.max(0, Math.floor((Date.now() - metricsAt) / 1000)),
      );
    } catch (cause) {
      if (signal?.aborted || axios.isCancel(cause) || requestId !== healthRequestSequence.current) return;

      setError(healthMessage(cause));
      if (axios.isAxiosError(cause) && cause.response?.status === 401) {
        router.replace("/login");
      } else if (axios.isAxiosError(cause) && cause.response?.status === 403) {
        router.replace("/");
      }
    } finally {
      if (requestId === healthRequestSequence.current) {
        healthRequestInFlight.current = false;
        if (!signal?.aborted) setLoading(false);
      }
    }
  }, [accessLoading, platformAdmin, router]);

  useEffect(() => {
    if (accessLoading) return;
    if (!platformAdmin) {
      router.replace("/");
      return;
    }

    const controller = new AbortController();
    healthRequestController.current = controller;
    const initial = window.setTimeout(() => void loadHealth(), 0);
    const interval = window.setInterval(() => void loadHealth(), 15_000);

    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
      controller.abort();

      if (healthRequestController.current === controller) {
        healthRequestController.current = null;
      }

      // Invalidate this lifecycle so its pending request cannot update state
      // or interfere with a later request.
      healthRequestSequence.current += 1;
      healthRequestInFlight.current = false;
    };
  }, [accessLoading, platformAdmin, router, loadHealth]);

  if (accessLoading || !platformAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-6">
        <p className="text-sm text-muted-foreground">
          {accessLoading ? "Verifying platform access…" : "Redirecting…"}
        </p>
      </div>
    );
  }

  const deliveries = health?.all_time.deliveries;
  const queue = health?.queue;
  const infrastructure = health?.infrastructure;
  const activity = health?.activity_24h;

  const kafkaMetricsStale =
    telemetryAgeSeconds == null ||
    telemetryAgeSeconds > (infrastructure?.heartbeat_timeout_seconds ?? 30);

  const workerStatus = infrastructure?.worker_status ?? "unknown";
  const kafkaStatus = kafkaMetricsStale && infrastructure?.kafka_status === "healthy"
    ? "stale"
    : infrastructure?.kafka_status ?? "unknown";

  return (
    <div className="min-h-screen bg-muted/30">
      <div className="flex min-h-screen">
        <DashboardSidebar />

        <main className="min-w-0 flex-1">
          <DashboardHeader
            title="Control Room"
            description="HookRelay operational health"
            actions={
              <Button variant="outline" size="sm" onClick={() => void loadHealth()} disabled={loading}>
                <RefreshCw className={`mr-2 size-4 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </Button>
            }
          />

          <DashboardContent>
            <section className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Activity className="size-5 text-muted-foreground" />
                  <h2 className="text-xl font-semibold">System overview</h2>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  Cross-workspace delivery and infrastructure snapshot. Automatically refreshes every 15 seconds.
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Snapshot: {dateTime(health?.generated_at)} · Last successful check: {dateTime(lastCheckedAt)}
                </p>
              </div>
              <Badge variant="outline">{loading ? "Refreshing" : error ? "Refresh failed" : health ? "Snapshot loaded" : "Waiting for data"}</Badge>
            </section>

            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
                <div>
                  <p className="font-medium">Health refresh failed</p>
                  <p className="mt-1">{error}</p>
                  {health && <p className="mt-1 text-muted-foreground">Showing the last successful snapshot.</p>}
                </div>
              </div>
            )}

            {!health && loading && (
              <p role="status" className="text-sm text-muted-foreground">Loading operational health…</p>
            )}

            {health && (
              <>
                {(() => {
                  const signals = buildOperationalSignals(
                    health,
                    isHealthSnapshotStale(health.generated_at),
                    kafkaMetricsStale,
                    workerStatus,
                    kafkaStatus,
                  );
                  const criticalCount = signals.filter((signal) => signal.severity === "critical").length;
                  const warningCount = signals.filter((signal) => signal.severity === "warning").length;
                  const infoCount = signals.filter((signal) => signal.severity === "info").length;

                  return (
                    <Card>
                      <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-base">
                          <AlertTriangle className="size-4" /> Operational signals
                        </CardTitle>
                        <CardDescription>
                          Prioritized indicators derived from the latest cross-workspace health snapshot.
                          Informational signals do not necessarily indicate an incident.
                        </CardDescription>
                      </CardHeader>
                      <CardContent>
                        <div className="mb-4 flex flex-wrap items-center gap-2" aria-label="Operational signal summary">
                          <span className="text-xs text-muted-foreground">
                            {signals.length} {signals.length === 1 ? "signal" : "signals"}
                          </span>
                          <Badge variant="destructive">{criticalCount} critical</Badge>
                          <Badge variant="outline" className="text-amber-600">{warningCount} warnings</Badge>
                          <Badge variant="outline" className="text-muted-foreground">{infoCount} info</Badge>
                        </div>
                        {signals.length === 0 ? (
                          <div className="flex items-start gap-3 rounded-lg border border-emerald-600/20 bg-emerald-600/5 p-4">
                            <CircleCheck className="mt-0.5 size-5 shrink-0 text-emerald-600" />
                            <div>
                              <p className="text-sm font-medium">No active operational alerts</p>
                              <p className="mt-1 text-sm text-muted-foreground">
                                No configured worker, Kafka, retry, processing, or outbox warning conditions were detected in this snapshot.
                              </p>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {signals.map((signal) => (
                              <div
                                key={signal.id}
                                className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border/60 p-3"
                              >
                                <div className="flex min-w-0 flex-1 items-start gap-3">
                                  <AlertTriangle
                                    className={`mt-0.5 size-4 shrink-0 ${
                                      signal.severity === "critical"
                                        ? "text-destructive"
                                        : signal.severity === "warning"
                                          ? "text-amber-600"
                                          : "text-muted-foreground"
                                    }`}
                                  />
                                  <div className="min-w-0">
                                    <p className="text-sm font-medium">{signal.title}</p>
                                    <p className="mt-1 text-sm text-muted-foreground">{signal.detail}</p>
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                  <Badge
                                    variant={signal.severity === "critical" ? "destructive" : "outline"}
                                    className={
                                      signal.severity === "warning"
                                        ? "text-amber-600"
                                        : signal.severity === "info"
                                          ? "text-muted-foreground"
                                          : ""
                                    }
                                  >
                                    {signal.severity.toUpperCase()}
                                  </Badge>
                                  <span className="inline-flex min-w-10 items-center justify-center rounded-md border border-border bg-muted/40 px-3 py-1 text-sm font-semibold tabular-nums">
                                    {signal.value}
                                  </span>
                                </div>
                                {signal.actionHref && signal.actionLabel && (
                                  <div className="w-full border-t border-border/60 pt-3">
                                    <Link
                                      href={signal.actionHref}
                                      className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
                                    >
                                      {signal.actionLabel} →
                                    </Link>
                                    <p className="mt-1 text-xs text-muted-foreground">
                                      The Control Room is cross-workspace; this link opens the currently selected workspace only.
                                    </p>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  );
                })()}

                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <Metric label="Total deliveries" value={number(deliveries?.total)} detail={`${number(deliveries?.queued)} queued · ${number(deliveries?.processing)} processing`} />
                  <Metric label="Delivered" value={number(deliveries?.delivered)} detail="Current delivery status" />
                  <Metric label="Failed" value={number(deliveries?.failed)} detail="Current delivery status" />
                  <Metric label="Terminal success rate" value={deliveries?.terminal_success_rate_percent == null ? "—" : `${deliveries.terminal_success_rate_percent.toFixed(2)}%`} detail="Delivered ÷ delivered + failed" />
                </div>

                <div className="grid gap-4 xl:grid-cols-2">
                  <Card id="worker-kafka-diagnostics" className="scroll-mt-6">
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2 text-base">
                        <Server className="size-4" /> Worker and Kafka
                      </CardTitle>
                      <CardDescription>
                        Worker heartbeats and the latest available Kafka consumer telemetry.
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <TelemetryStatus
                        label="Worker status"
                        value={workerStatus}
                        detail={`${number(infrastructure?.active_worker_instances)} active of ${number(infrastructure?.known_worker_instances)} known · heartbeat threshold ${number(infrastructure?.heartbeat_timeout_seconds)}s`}
                        stale={workerStatus !== "healthy"}
                      />
                      <TelemetryStatus
                        label="Kafka status"
                        value={kafkaStatus}
                        detail={`Latest metrics: ${dateTime(infrastructure?.kafka_metrics_at)}${telemetryAgeSeconds == null ? "" : ` · ${age(telemetryAgeSeconds)} ago`}`}
                        stale={kafkaStatus !== "healthy"}
                      />
                      <TelemetryStatus
                        label="Consumer lag"
                        value={
                          kafkaMetricsStale || infrastructure?.consumer_lag == null
                            ? "stale / unknown"
                            : number(infrastructure.consumer_lag)
                        }
                        detail="Messages reported behind the consumer"
                        stale={kafkaMetricsStale}
                      />
                      <TelemetryStatus
                        label="Assigned partitions"
                        value={
                          kafkaMetricsStale || infrastructure?.assigned_partitions == null
                            ? "stale / unknown"
                            : number(infrastructure.assigned_partitions)
                        }
                        detail="Partitions currently assigned to workers"
                        stale={kafkaMetricsStale}
                      />
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2 text-base">
                        <Workflow className="size-4" /> Queue and outbox
                      </CardTitle>
                      <CardDescription>Backlog, retry readiness and potentially stuck processing.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="flex justify-between gap-3 text-sm"><span>Queued deliveries</span><strong>{number(queue?.deliveries.queued_total)}</strong></div>
                      <div className="flex justify-between gap-3 text-sm"><span>Due for retry</span><strong>{number(queue?.deliveries.due_for_retry)}</strong></div>
                      <div className="flex justify-between gap-3 text-sm"><span>Scheduled for future</span><strong>{number(queue?.deliveries.scheduled_for_future)}</strong></div>
                      <div className="flex justify-between gap-3 text-sm"><span>Missing retry timestamp</span><strong>{number(queue?.deliveries.missing_retry_timestamp)}</strong></div>
                      <div className="flex justify-between gap-3 text-sm"><span>Oldest queued age</span><strong>{age(queue?.deliveries.oldest_queued_age_seconds ?? null)}</strong></div>
                      <div className="flex justify-between gap-3 text-sm"><span>Stale-processing candidates</span><strong>{number(queue?.deliveries.stale_processing_candidates)}</strong></div>
                      <div className="border-t border-border/60 pt-3">
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Outbox</p>
                        <div className="flex justify-between gap-3 text-sm"><span>Pending messages</span><strong>{number(queue?.outbox.pending)}</strong></div>
                        <div className="mt-2 flex justify-between gap-3 text-sm"><span>Due for publish</span><strong>{number(queue?.outbox.due_for_publish)}</strong></div>
                        <div className="mt-2 flex justify-between gap-3 text-sm"><span>Oldest pending age</span><strong>{age(queue?.outbox.oldest_pending_age_seconds ?? null)}</strong></div>
                      </div>
                    </CardContent>
                  </Card>
                </div>

                <div className="grid gap-4 xl:grid-cols-2">
                  <Card>
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2 text-base">
                        <Activity className="size-4" /> Activity · 24 hours
                      </CardTitle>
                      <CardDescription>Recent activity totals supplied by the platform health API.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="flex justify-between gap-3 text-sm"><span>Events created</span><strong>{number(activity?.events_created)}</strong></div>
                      <div className="flex justify-between gap-3 text-sm"><span>Deliveries created</span><strong>{number(activity?.deliveries_created)}</strong></div>
                      <div className="flex justify-between gap-3 text-sm"><span>Delivery attempts</span><strong>{number(activity?.attempts.total)}</strong></div>
                      <div className="flex justify-between gap-3 text-sm"><span>Successful attempts</span><strong>{number(activity?.attempts.successful)}</strong></div>
                      <div className="flex justify-between gap-3 text-sm"><span>Failed attempts</span><strong>{number(activity?.attempts.failed)}</strong></div>
                      <div className="flex justify-between gap-3 text-sm"><span>Average response time</span><strong>{activity?.attempts.average_response_time_ms == null ? "—" : `${activity.attempts.average_response_time_ms} ms`}</strong></div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2 text-base">
                        <Clock3 className="size-4" /> Operational notes
                      </CardTitle>
                      <CardDescription>How to interpret this snapshot.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3 text-sm text-muted-foreground">
                      <p>Worker health is based on recent heartbeats. A stale worker may be offline or unable to report.</p>
                      <p>Kafka lag and assigned partitions are only shown as current when their telemetry is within the configured heartbeat freshness window.</p>
                      <p>Stale-processing candidates are diagnostic signals, not proof that a delivery is permanently stuck.</p>
                      <p>This endpoint provides aggregate activity, not a chronological event feed. No event list is inferred here.</p>
                    </CardContent>
                  </Card>
                </div>
              </>
            )}
          </DashboardContent>
        </main>
      </div>
    </div>
  );
}
