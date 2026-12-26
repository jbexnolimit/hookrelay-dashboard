import { api } from "./client";

export type EndpointDeliveryCount = {
  endpoint_id: number;
  total: number;
  delivered: number;
  failed: number;
  in_progress: number;
};

export type EndpointDeliveryCountsResponse = {
  total_deliveries: number;
  counts: EndpointDeliveryCount[];
};

export async function getEndpointDeliveryCounts(
  clientId?: string,
): Promise<EndpointDeliveryCountsResponse> {
  const { data } = await api.get<EndpointDeliveryCountsResponse>(
    "/webhooks/delivery-counts/",
    clientId ? { headers: { "X-HookRelay-Client": clientId } } : undefined,
  );
  return data;
}
import type {
  WebhookEndpoint,
  WebhookEndpointFilters,
  WebhookEndpointPayload,
} from "./types/endpoint";

export async function getEndpoints(
  filters: WebhookEndpointFilters = {},
  clientId?: string,
): Promise<WebhookEndpoint[]> {
  const { data } = await api.get<WebhookEndpoint[]>("/webhooks/", {
    params: filters,
    ...(clientId ? { headers: { "X-HookRelay-Client": clientId } } : {}),
  });

  return data;
}

export async function getEndpoint(
  id: number,
  clientId?: string,
): Promise<WebhookEndpoint> {
  const { data } = await api.get<WebhookEndpoint>(
    `/webhooks/${id}/`,
    clientId ? { headers: { "X-HookRelay-Client": clientId } } : undefined,
  );

  return data;
}

export async function createEndpoint(
  payload: WebhookEndpointPayload,
  clientId?: string,
): Promise<WebhookEndpoint> {
  const { data } = await api.post<WebhookEndpoint>(
    "/webhooks/",
    payload,
    clientId
      ? { headers: { "X-HookRelay-Client": clientId } }
      : undefined,
  );

  return data;
}

export async function updateEndpoint(
  id: number,
  payload: Partial<WebhookEndpointPayload>,
  clientId?: string,
): Promise<WebhookEndpoint> {
  const { data } = await api.patch<WebhookEndpoint>(
    `/webhooks/${id}/`,
    payload,
    clientId ? { headers: { "X-HookRelay-Client": clientId } } : undefined,
  );

  return data;
}

export async function deleteEndpoint(
  id: number,
  clientId?: string,
): Promise<void> {
  await api.delete(
    `/webhooks/${id}/`,
    clientId ? { headers: { "X-HookRelay-Client": clientId } } : undefined,
  );
}
