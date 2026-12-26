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

export async function getEndpointDeliveryCounts():
Promise<EndpointDeliveryCountsResponse> {
  const { data } = await api.get<EndpointDeliveryCountsResponse>(
    "/webhooks/delivery-counts/",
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
): Promise<WebhookEndpoint> {
  const { data } = await api.get<WebhookEndpoint>(`/webhooks/${id}/`);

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
): Promise<WebhookEndpoint> {
  const { data } = await api.patch<WebhookEndpoint>(
    `/webhooks/${id}/`,
    payload,
  );

  return data;
}

export async function deleteEndpoint(id: number): Promise<void> {
  await api.delete(`/webhooks/${id}/`);
}
