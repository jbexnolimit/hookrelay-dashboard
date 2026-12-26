"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  CircleAlert,
  Clock3,
  FlaskConical,
  LoaderCircle,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Webhook,
  XCircle,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";

import { useClientContext } from "@/components/providers/client-provider";
import { DashboardSidebar } from "@/components/dashboard/dashboard-navigation";
import { DashboardHeader } from "@/components/dashboard/dashboard-header";
import { DashboardContent } from "@/components/dashboard/dashboard-content";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  createEndpoint,
  createEvent,
  getDelivery,
  getDeliveryAttempts,
  getEndpoints,
} from "@/lib/api";
import type {
  Delivery,
  DeliveryAttempt,
  WebhookEndpoint,
  WebhookEndpointPayload,
} from "@/lib/api";

const scenarios = [
  {
    id: "success",
    title: "Successful delivery",
    description: "The mock receiver accepts the event and returns HTTP 200.",
    eventType: "scenario.success",
    slug: "scenario-lab-success",
    endpointName: "Scenario Lab — Success",
    url: "http://mock-receiver:8080/success",
    expectedStatus: 200,
    tone: "success",
    Icon: CheckCircle2,
  },
  {
    id: "rate-limit",
    title: "Rate limited",
    description: "The mock receiver returns HTTP 429 to exercise retry handling.",
    eventType: "scenario.rate_limit",
    slug: "scenario-lab-rate-limit",
    endpointName: "Scenario Lab — Rate Limit",
    url: "http://mock-receiver:8080/rate-limit",
    expectedStatus: 429,
    tone: "warning",
    Icon: Clock3,
  },
  {
    id: "server-error",
    title: "Server error",
    description: "The mock receiver returns HTTP 500 to exercise failure handling.",
    eventType: "scenario.server_error",
    slug: "scenario-lab-server-error",
    endpointName: "Scenario Lab — Server Error",
    url: "http://mock-receiver:8080/fail",
    expectedStatus: 500,
    tone: "danger",
    Icon: ShieldAlert,
  },
] as const;

type Scenario = (typeof scenarios)[number];

type ScenarioRun = {
  key: string;
  scenarioId: Scenario["id"];
  eventId: number;
  eventType: string;
  createdAt: string;
  deliveries: Delivery[];
};

function relativeTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unknown time"
    : formatDistanceToNow(date, { addSuffix: true });
}

function StatusBadge({ status }: { status: string }) {
  const normalized = status.toLowerCase();
  const styles: Record<string, string> = {
    delivered:
      "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300",
    failed:
      "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300",
    queued:
      "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-300",
    processing:
      "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300",
  };

  return (
    <Badge variant="outline" className={styles[normalized] ?? ""}>
      {status || "unknown"}
    </Badge>
  );
}

function shouldPollDelivery(value: Delivery) {
  const status = value.status.toLowerCase();

  return (
    status === "queued" ||
    status === "processing" ||
    (status === "failed" &&
      value.attempt_count < value.max_attempts &&
      value.next_retry_at !== null)
  );
}

function DeliveryRunCard({ delivery, clientId }: { delivery: Delivery; clientId: string }) {
  const deliveryQuery = useQuery({
    queryKey: ["scenario-lab-delivery", clientId, delivery.id],
    queryFn: () => getDelivery(delivery.id, clientId),
    refetchInterval: (query) =>
      shouldPollDelivery(query.state.data ?? delivery) ? 3000 : false,
  });

  const current = deliveryQuery.data ?? delivery;

  const attemptsQuery = useQuery({
    queryKey: ["scenario-lab-attempts", clientId, delivery.id],
    queryFn: () => getDeliveryAttempts(delivery.id, clientId),
    refetchInterval: shouldPollDelivery(current) ? 3000 : false,
  });

  const attempts: DeliveryAttempt[] = attemptsQuery.data ?? [];
  const active = shouldPollDelivery(current);

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">
            {current.endpoint_name} · Delivery #{current.id}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Event: {current.event_type}
          </p>
        </div>
        <StatusBadge status={current.status} />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-md bg-muted/50 p-3">
          <p className="text-xs text-muted-foreground">Attempts</p>
          <p className="mt-1 text-lg font-semibold tabular-nums">
            {current.attempt_count} / {current.max_attempts}
          </p>
        </div>
        <div className="rounded-md bg-muted/50 p-3">
          <p className="text-xs text-muted-foreground">Last HTTP status</p>
          <p className="mt-1 text-lg font-semibold tabular-nums">
            {current.last_http_status ?? "—"}
          </p>
        </div>
        <div className="rounded-md bg-muted/50 p-3">
          <p className="text-xs text-muted-foreground">Next retry</p>
          <p className="mt-1 text-sm font-medium">
            {current.next_retry_at
              ? relativeTime(current.next_retry_at)
              : "Not scheduled"}
          </p>
        </div>
      </div>

      {current.last_error && (
        <p className="break-words text-sm text-destructive">
          {current.last_error}
        </p>
      )}

      {attemptsQuery.isError && (
        <p className="text-xs text-muted-foreground">
          Attempt history could not be loaded.
        </p>
      )}

      {attempts.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">Actual attempt history</p>
          {attempts.map((attempt) => (
            <div
              key={attempt.id}
              className="flex flex-col gap-1 border-l-2 pl-3 text-sm sm:flex-row sm:items-start sm:justify-between"
            >
              <div className="min-w-0">
                <p>
                  Attempt {attempt.attempt_number}
                  {" · "}
                  {attempt.result}
                  {attempt.http_status_code != null
                    ? ` · HTTP ${attempt.http_status_code}`
                    : ""}
                </p>
                {(attempt.error_message || attempt.response_body) && (
                  <p className="mt-1 break-words text-xs text-muted-foreground">
                    {attempt.error_message || attempt.response_body}
                  </p>
                )}
              </div>
              <span className="shrink-0 text-xs text-muted-foreground">
                {relativeTime(attempt.attempted_at)}
              </span>
            </div>
          ))}
        </div>
      )}

      {active && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <LoaderCircle className="size-3.5 animate-spin" />
          Refreshing delivery status and attempts…
        </p>
      )}
    </div>
  );
}

export function ScenarioLabPage() {
  const { selectedClientId, loading } = useClientContext();

  return (
    <ScenarioLabContent
      key={selectedClientId ?? "no-workspace"}
      selectedClientId={selectedClientId}
      workspaceLoading={loading}
    />
  );
}

function ScenarioLabContent({
  selectedClientId,
  workspaceLoading,
}: {
  selectedClientId: string | null;
  workspaceLoading: boolean;
}) {
  const queryClient = useQueryClient();
  const [runs, setRuns] = useState<ScenarioRun[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const endpointsQuery = useQuery({
    queryKey: ["scenario-lab-endpoints", selectedClientId],
    queryFn: () => getEndpoints({}, selectedClientId ?? undefined),
    enabled: !workspaceLoading && selectedClientId !== null,
  });

  const setupMutation = useMutation({
    mutationFn: async ({ clientId }: { clientId: string }) => {
      const existing = await getEndpoints({}, clientId);
      const results: string[] = [];

      for (const scenario of scenarios) {
        const matchingSlug = existing.filter(
          (endpoint) => endpoint.slug === scenario.slug,
        );

        if (matchingSlug.length > 1) {
          throw new Error(
            `Multiple endpoints use slug "${scenario.slug}". Resolve that conflict before continuing.`,
          );
        }

        const endpoint = matchingSlug[0];
        if (endpoint) {
          const matches =
            endpoint.url === scenario.url &&
            endpoint.name === scenario.endpointName &&
            endpoint.is_active &&
            endpoint.event_types.length === 1 &&
            endpoint.event_types[0] === scenario.eventType;

          if (!matches) {
            throw new Error(
              `Endpoint "${scenario.slug}" already exists with a different configuration. It was not changed.`,
            );
          }

          results.push(`Reused ${scenario.title}`);
          continue;
        }

        const payload: WebhookEndpointPayload = {
          slug: scenario.slug,
          name: scenario.endpointName,
          url: scenario.url,
          event_types: [scenario.eventType],
          is_active: true,
        };

        await createEndpoint(payload, clientId);
        results.push(`Created ${scenario.title}`);
      }

      return { results, clientId };
    },
    onSuccess: async ({ results, clientId }) => {
      setError("");
      setNotice(results.join(" · "));
      await queryClient.invalidateQueries({
        queryKey: ["scenario-lab-endpoints", clientId],
      });
      await queryClient.invalidateQueries({
        queryKey: ["endpoints", clientId],
      });
    },
    onError: (cause: unknown, variables) => {
      setNotice("");
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to set up the demo receivers.",
      );
      if (variables?.clientId) {
        void queryClient.invalidateQueries({
          queryKey: ["scenario-lab-endpoints", variables.clientId],
        });
      }
    },
  });

  const runMutation = useMutation({
    mutationFn: async ({
      scenario,
      clientId,
    }: {
      scenario: Scenario;
      clientId: string;
    }) => {
      const endpoints = await getEndpoints({}, clientId);
      const endpoint = endpoints.find((item) => item.slug === scenario.slug);

      if (
        !endpoint ||
        endpoint.url !== scenario.url ||
        endpoint.name !== scenario.endpointName ||
        !endpoint.is_active ||
        endpoint.event_types.length !== 1 ||
        endpoint.event_types[0] !== scenario.eventType
      ) {
        throw new Error(
          `The "${scenario.title}" receiver is not configured correctly. Run demo setup first.`,
        );
      }

      return {
        scenario,
        clientId,
        response: await createEvent({
          event_type: scenario.eventType,
          payload: {
            source: "hookrelay-scenario-lab",
            scenario: scenario.id,
            expected_http_status: scenario.expectedStatus,
            generated_at: new Date().toISOString(),
          },
          idempotency_key: `scenario-lab-${scenario.id}-${crypto.randomUUID()}`,
        }, clientId),
      };
    },
    onSuccess: async ({ scenario, response, clientId }) => {
      setError("");
      setNotice(
        response.idempotent_replay
          ? `Existing event replayed for ${scenario.title}.`
          : `Published ${scenario.title} as event #${response.event.id}.`,
      );
      setRuns((previous) => [
        {
          key: `${scenario.id}-${response.event.id}-${Date.now()}`,
          scenarioId: scenario.id,
          eventId: response.event.id,
          eventType: response.event.event_type,
          createdAt: response.event.created_at,
          deliveries: response.deliveries,
        },
        ...previous,
      ]);
      await queryClient.invalidateQueries({ queryKey: ["events", clientId] });
      await queryClient.invalidateQueries({ queryKey: ["deliveries", clientId] });
    },
    onError: (cause: unknown) => {
      setNotice("");
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to publish the scenario event.",
      );
    },
  });

  const configuredEndpoints = endpointsQuery.data ?? [];
  const ready = scenarios.every((scenario) =>
    configuredEndpoints.some(
      (endpoint: WebhookEndpoint) =>
        endpoint.slug === scenario.slug &&
        endpoint.url === scenario.url &&
        endpoint.name === scenario.endpointName &&
        endpoint.is_active &&
        endpoint.event_types.length === 1 &&
        endpoint.event_types[0] === scenario.eventType,
    ),
  );

  return (
    <div className="min-h-screen bg-muted/30">
      <div className="flex min-h-screen">
        <DashboardSidebar />

        <div className="min-w-0 flex-1">
          <DashboardHeader
            title="Scenario Lab"
            description="Controlled webhook delivery experiments"
          />

          <DashboardContent>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">
                    <FlaskConical className="mr-1 size-3" />
                    Development lab
                  </Badge>
                  <Badge variant="secondary">Mock receiver only</Badge>
                </div>
                <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                  Webhook Scenario Lab
                </h1>
                <p className="max-w-2xl text-sm text-muted-foreground sm:text-base">
                  Publish controlled test events and inspect the real delivery
                  lifecycle, HTTP responses, retries, and attempt history.
                </p>
              </div>

              <Button
                onClick={() => {
                  if (selectedClientId) {
                    setupMutation.mutate({ clientId: selectedClientId });
                  }
                }}
                disabled={
                  workspaceLoading ||
                  !selectedClientId ||
                  setupMutation.isPending
                }
              >
                {setupMutation.isPending ? (
                  <LoaderCircle className="mr-2 size-4 animate-spin" />
                ) : (
                  <Webhook className="mr-2 size-4" />
                )}
                {setupMutation.isPending
                  ? "Setting up receivers…"
                  : "Set up demo receivers"}
              </Button>
            </div>

            <Card className="border-amber-500/30">
              <CardContent className="flex items-start gap-3 p-4">
                <ShieldCheck className="mt-0.5 size-5 shrink-0 text-amber-600" />
                <div className="space-y-1">
                  <p className="font-medium">Safe, intentional test traffic</p>
                  <p className="text-sm text-muted-foreground">
                    These scenarios target the fixed Docker mock receiver at
                    {" "}
                    <code>mock-receiver:8080</code>. Setup only creates or
                    reuses the three known demo endpoints. It does not accept
                    arbitrary destination URLs, and publishing a scenario
                    creates a real event and delivery in the selected workspace.
                  </p>
                </div>
              </CardContent>
            </Card>

            {!workspaceLoading && !selectedClientId && (
              <Card>
                <CardContent className="p-5 text-sm text-muted-foreground">
                  Select a workspace before using Scenario Lab.
                </CardContent>
              </Card>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-destructive/40 p-3 text-sm text-destructive"
              >
                <XCircle className="mt-0.5 size-4 shrink-0" />
                <p>{error}</p>
              </div>
            )}

            {notice && !error && (
              <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
                {notice}
              </div>
            )}

            <div className="grid gap-4 lg:grid-cols-3">
              {scenarios.map((scenario) => {
                const Icon = scenario.Icon;
                const endpoint = configuredEndpoints.find(
                  (item) => item.slug === scenario.slug,
                );
                const scenarioReady =
                  endpoint?.url === scenario.url &&
                  endpoint?.name === scenario.endpointName &&
                  endpoint?.is_active &&
                  endpoint.event_types.length === 1 &&
                  endpoint.event_types[0] === scenario.eventType;

                const toneClass =
                  scenario.tone === "success"
                    ? "text-emerald-600"
                    : scenario.tone === "warning"
                      ? "text-amber-600"
                      : "text-red-600";

                return (
                  <Card key={scenario.id} className="flex flex-col">
                    <CardHeader>
                      <div className="flex items-start justify-between gap-3">
                        <div className={`rounded-lg bg-muted p-2 ${toneClass}`}>
                          <Icon className="size-5" />
                        </div>
                        <Badge variant="outline">HTTP {scenario.expectedStatus}</Badge>
                      </div>
                      <CardTitle className="pt-2">{scenario.title}</CardTitle>
                      <CardDescription>{scenario.description}</CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-1 flex-col gap-4">
                      <div className="space-y-1 rounded-md bg-muted/40 p-3">
                        <p className="text-xs text-muted-foreground">Event type</p>
                        <code className="break-all text-sm">{scenario.eventType}</code>
                        <Separator className="my-2" />
                        <p className="text-xs text-muted-foreground">Fixed receiver</p>
                        <code className="break-all text-xs">{scenario.url}</code>
                      </div>

                      <div className="mt-auto space-y-3">
                        <p className="flex items-center gap-2 text-xs text-muted-foreground">
                          {endpointsQuery.isLoading ? (
                            <LoaderCircle className="size-3.5 animate-spin" />
                          ) : scenarioReady ? (
                            <CheckCircle2 className="size-3.5 text-emerald-600" />
                          ) : (
                            <CircleAlert className="size-3.5" />
                          )}
                          {endpointsQuery.isLoading
                            ? "Checking receiver…"
                            : scenarioReady
                              ? "Receiver ready"
                              : "Setup required"}
                        </p>
                        <Button
                          className="w-full"
                          variant="outline"
                          disabled={
                            !selectedClientId ||
                            !ready ||
                            setupMutation.isPending ||
                            runMutation.isPending ||
                            endpointsQuery.isLoading
                          }
                          onClick={() => {
                            setError("");
                            setNotice("");
                            if (selectedClientId) {
                              runMutation.mutate({
                                scenario,
                                clientId: selectedClientId,
                              });
                            }
                          }}
                        >
                          {runMutation.isPending &&
                          runMutation.variables?.scenario.id === scenario.id ? (
                            <LoaderCircle className="mr-2 size-4 animate-spin" />
                          ) : (
                            <Send className="mr-2 size-4" />
                          )}
                          Run scenario
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>

            <section className="space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-xl font-semibold">Live delivery runs</h2>
                  <p className="text-sm text-muted-foreground">
                    Actual delivery records and worker attempt history; no simulated status counters.
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    const deliveryIds = [
                      ...new Set(
                        runs.flatMap((run) =>
                          run.deliveries.map((delivery) => delivery.id),
                        ),
                      ),
                    ];

                    for (const deliveryId of deliveryIds) {
                      void queryClient.invalidateQueries({
                        queryKey: ["scenario-lab-delivery", deliveryId],
                      });
                      void queryClient.invalidateQueries({
                        queryKey: ["scenario-lab-attempts", deliveryId],
                      });
                    }
                  }}
                >
                  <RefreshCw className="mr-2 size-4" />
                  Refresh
                </Button>
              </div>

              {runs.length === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
                    <Terminal className="size-8 text-muted-foreground" />
                    <p className="font-medium">No scenarios run yet</p>
                    <p className="max-w-md text-sm text-muted-foreground">
                      Set up the demo receivers, then run any scenario to see its
                      real delivery and retry history here.
                    </p>
                  </CardContent>
                </Card>
              ) : (
                <div className="space-y-5">
                  {runs.map((run) => {
                    const scenario = scenarios.find(
                      (item) => item.id === run.scenarioId,
                    );

                    return (
                      <Card key={run.key}>
                        <CardHeader>
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <CardTitle className="text-base">
                                {scenario?.title ?? run.eventType}
                              </CardTitle>
                              <CardDescription>
                                Event #{run.eventId} · Published {relativeTime(run.createdAt)}
                              </CardDescription>
                            </div>
                            <Link
                              href="/events"
                              className="inline-flex items-center text-sm text-primary hover:underline"
                            >
                              Events <ArrowUpRight className="ml-1 size-3.5" />
                            </Link>
                          </div>
                        </CardHeader>
                        <CardContent className="space-y-3">
                          {run.deliveries.length === 0 ? (
                            <p className="text-sm text-muted-foreground">
                              The event was accepted, but no matching delivery was returned.
                              Check the endpoint subscription and workspace.
                            </p>
                          ) : (
                            run.deliveries.map((delivery) => (
                              <DeliveryRunCard
                                key={`${run.key}-${delivery.id}`}
                                delivery={delivery}
                                clientId={selectedClientId!}
                              />
                            ))
                          )}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </section>

            <Separator />

            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <Activity className="size-4" />
              Need the full delivery view?
              <Link href="/deliveries" className="text-primary hover:underline">
                Open Deliveries
              </Link>
            </div>
          </DashboardContent>
        </div>
      </div>
    </div>
  );
}
