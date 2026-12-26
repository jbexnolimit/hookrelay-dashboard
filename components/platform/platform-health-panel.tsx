"use client";

import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { AlertCircle, Activity, RefreshCw, Server, Workflow } from "lucide-react";

import { api } from "@/lib/api/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type Workspace = {
  id: string;
  client_no: string;
  name: string;
  is_active: boolean;
  events: number;
  deliveries: number;
  delivered: number;
  failed: number;
  events_created_24h: number;
  deliveries_created_24h: number;
};

type Health = {
  generated_at: string;
  workspaces: {
    total: number;
    active: number;
    inactive: number;
    page: number;
    page_size: number;
    pages: number;
    has_next: boolean;
    has_previous: boolean;
    items: Workspace[];
  };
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
    delivery_creation_cohort_current_status: {
      queued: number;
      processing: number;
      delivered: number;
      failed: number;
    };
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
    note: string;
  };
};

function count(value: number | null | undefined): string {
  return value == null ? "—" : new Intl.NumberFormat().format(value);
}

function percent(value: number | null): string {
  return value == null ? "No terminal deliveries yet" : `${value.toFixed(2)}%`;
}

function age(seconds: number | null): string {
  if (seconds == null) return "None";
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
  return `${Math.floor(seconds / 86400)}d ${Math.floor((seconds % 86400) / 3600)}h`;
}

function timestamp(value: string | null | undefined): string {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "Unknown" : parsed.toLocaleString();
}

function statusLabel(value: string | null | undefined): string {
  return value ? value.replaceAll("_", " ") : "unknown";
}

function messageFor(error: unknown): string {
  if (axios.isAxiosError(error)) {
    if (error.response?.status === 401) return "Your session expired. Sign in again.";
    if (error.response?.status === 403) return "Platform Super Admin permission is required to view platform health.";
    if (!error.response) return "Cannot reach HookRelay. Check that the dashboard and backend are running.";
  }
  return "Could not load platform health. Please try again.";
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

export function PlatformHealthPanel() {
  const [health, setHealth] = useState<Health | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [metricsAgeSeconds, setMetricsAgeSeconds] = useState<number | null>(null);

  const loadHealth = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const response = await api.get<Health>(
        `/platform/health/?page=${page}&page_size=10`,
        { signal },
      );
      if (signal?.aborted) return;

      setHealth(response.data);

      const metricsAt = response.data.infrastructure.kafka_metrics_at
        ? new Date(response.data.infrastructure.kafka_metrics_at).getTime()
        : null;
      setMetricsAgeSeconds(
        metricsAt == null || Number.isNaN(metricsAt)
          ? null
          : Math.max(0, (Date.now() - metricsAt) / 1000),
      );
    } catch (cause) {
      if (signal?.aborted || axios.isCancel(cause)) return;
      setError(messageFor(cause));
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, [page]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void loadHealth(controller.signal);
    }, 0);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [loadHealth]);

  const deliveries = health?.all_time.deliveries;
  const activity = health?.activity_24h;
  const queue = health?.queue;
  const infrastructure = health?.infrastructure;

  const kafkaMetricsStale =
    metricsAgeSeconds == null ||
    !Number.isFinite(metricsAgeSeconds) ||
    metricsAgeSeconds > (infrastructure?.heartbeat_timeout_seconds ?? 30);

  const kafkaStatus =
    kafkaMetricsStale && infrastructure?.kafka_status === "healthy"
      ? "stale"
      : infrastructure?.kafka_status ?? "unknown";

  return (
    <section aria-labelledby="platform-health-title" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="size-5 text-muted-foreground" />
            <h2 id="platform-health-title" className="text-xl font-semibold">
              Platform health
            </h2>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Cross-workspace delivery, queue and activity overview.
          </p>
          {health && (
            <p className="mt-1 text-xs text-muted-foreground">
              Snapshot generated {timestamp(health.generated_at)} · Activity window: 24 hours
            </p>
          )}
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadHealth()} disabled={loading}>
          <RefreshCw className={`mr-2 size-4 ${loading ? "animate-spin" : ""}`} />
          Refresh health
        </Button>
      </div>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div>
            <p className="font-medium">Health data unavailable</p>
            <p className="mt-1">{error}</p>
          </div>
        </div>
      )}

      {error && health && (
        <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-sm text-muted-foreground">
          Showing the last successful snapshot from {timestamp(health.generated_at)}. Some values may be outdated until refresh succeeds.
        </p>
      )}

      {!health && loading && (
        <p role="status" className="text-sm text-muted-foreground">Loading platform health…</p>
      )}

      {health && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Workspaces" value={count(health.workspaces.total)} detail={`${count(health.workspaces.active)} active · ${count(health.workspaces.inactive)} inactive`} />
            <Metric label="All-time deliveries" value={count(deliveries?.total)} detail={`${count(deliveries?.delivered)} delivered · ${count(deliveries?.failed)} failed current status`} />
            <Metric label="Terminal success rate" value={percent(deliveries?.terminal_success_rate_percent ?? null)} detail="Delivered ÷ delivered + failed" />
            <Metric label="Events created · 24h" value={count(activity?.events_created)} detail={`${count(activity?.deliveries_created)} deliveries created in the same window`} />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Workflow className="size-4" /> Delivery queue
                </CardTitle>
                <CardDescription>Current queue state, retry timing and outbox backlog.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Deliveries</p>
                  <div className="flex justify-between gap-3 text-sm"><span>Queued</span><strong>{count(queue?.deliveries.queued_total)}</strong></div>
                  <div className="flex justify-between gap-3 text-sm"><span>Due for retry</span><strong>{count(queue?.deliveries.due_for_retry)}</strong></div>
                  <div className="flex justify-between gap-3 text-sm"><span>Scheduled for future</span><strong>{count(queue?.deliveries.scheduled_for_future)}</strong></div>
                  <div className="flex justify-between gap-3 text-sm"><span>Missing retry timestamp</span><strong>{count(queue?.deliveries.missing_retry_timestamp)}</strong></div>
                  <div className="flex justify-between gap-3 text-sm"><span>Oldest queued age</span><strong>{age(queue?.deliveries.oldest_queued_age_seconds ?? null)}</strong></div>
                  <div className="flex justify-between gap-3 text-sm"><span>Stale-processing candidates</span><strong>{count(queue?.deliveries.stale_processing_candidates)}</strong></div>
                </div>
                <div className="space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Outbox</p>
                  <div className="flex justify-between gap-3 text-sm"><span>Pending</span><strong>{count(queue?.outbox.pending)}</strong></div>
                  <div className="flex justify-between gap-3 text-sm"><span>Due for publish</span><strong>{count(queue?.outbox.due_for_publish)}</strong></div>
                  <div className="flex justify-between gap-3 text-sm"><span>Scheduled for future</span><strong>{count(queue?.outbox.scheduled_for_future)}</strong></div>
                  <div className="flex justify-between gap-3 text-sm"><span>Oldest pending age</span><strong>{age(queue?.outbox.oldest_pending_age_seconds ?? null)}</strong></div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Server className="size-4" /> Attempts and infrastructure
                </CardTitle>
                <CardDescription>Attempt response timings and instrumentation coverage.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex justify-between gap-3 text-sm"><span>Attempts · 24h</span><strong>{count(activity?.attempts.total)}</strong></div>
                <div className="flex justify-between gap-3 text-sm"><span>Successful attempts · 24h</span><strong>{count(activity?.attempts.successful)}</strong></div>
                <div className="flex justify-between gap-3 text-sm"><span>Failed attempts · 24h</span><strong>{count(activity?.attempts.failed)}</strong></div>
                <div className="flex justify-between gap-3 text-sm"><span>Average response time</span><strong>{activity?.attempts.average_response_time_ms == null ? "—" : `${activity.attempts.average_response_time_ms} ms`}</strong></div>
                <div className="border-t border-border/60 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm">Worker status</span>
                    <Badge variant="outline">
                      {statusLabel(infrastructure?.worker_status)}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {count(infrastructure?.active_worker_instances)} active of{" "}
                    {count(infrastructure?.known_worker_instances)} known · heartbeat threshold{" "}
                    {count(infrastructure?.heartbeat_timeout_seconds)}s
                  </p>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm">Kafka status</span>
                    <Badge variant="outline">{statusLabel(kafkaStatus)}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Latest metrics: {timestamp(infrastructure?.kafka_metrics_at)}
                    {metricsAgeSeconds != null &&
                      Number.isFinite(metricsAgeSeconds) &&
                      ` · ${age(Math.floor(Math.max(0, metricsAgeSeconds)))} ago`}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm">Consumer lag</span>
                    <strong>
                      {kafkaMetricsStale
                        ? "Stale / unknown"
                        : count(infrastructure?.consumer_lag)}
                    </strong>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm">Assigned partitions</span>
                    <strong>
                      {kafkaMetricsStale
                        ? "Stale / unknown"
                        : count(infrastructure?.assigned_partitions)}
                    </strong>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {infrastructure?.note}
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Workspace health</CardTitle>
              <CardDescription>
                Per-workspace activity and current delivery status. Counts are all-time unless marked 24h.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Workspace</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Events · 24h</TableHead>
                    <TableHead>Deliveries · 24h</TableHead>
                    <TableHead>All-time deliveries</TableHead>
                    <TableHead>Delivered now</TableHead>
                    <TableHead>Failed now</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {health.workspaces.items.map((workspace) => (
                    <TableRow key={workspace.id}>
                      <TableCell>
                        <div className="font-medium">{workspace.name}</div>
                        <div className="mt-1 text-xs text-muted-foreground">{workspace.client_no}</div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className={workspace.is_active ? "text-emerald-600" : "text-muted-foreground"}>
                          {workspace.is_active ? "Active" : "Inactive"}
                        </Badge>
                      </TableCell>
                      <TableCell>{count(workspace.events_created_24h)}</TableCell>
                      <TableCell>{count(workspace.deliveries_created_24h)}</TableCell>
                      <TableCell>{count(workspace.deliveries)}</TableCell>
                      <TableCell>{count(workspace.delivered)}</TableCell>
                      <TableCell>{count(workspace.failed)}</TableCell>
                    </TableRow>
                  ))}
                  {health.workspaces.items.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                        No workspaces found.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-muted-foreground">
                  Page {health.workspaces.page} of {health.workspaces.pages} · {count(health.workspaces.total)} workspaces
                </p>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={!health.workspaces.has_previous || loading} onClick={() => setPage((current) => Math.max(1, current - 1))}>
                    Previous
                  </Button>
                  <Button variant="outline" size="sm" disabled={!health.workspaces.has_next || loading} onClick={() => setPage((current) => current + 1)}>
                    Next
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </section>
  );
}
