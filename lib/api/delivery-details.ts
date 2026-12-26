import { api } from "./client";
import type { Delivery } from "./types/delivery";
import type { DeliveryAttempt } from "./types/delivery-attempt";

export interface RetryDeliveryResponse {
  message: string;
  delivery: Delivery;
}

export async function getDelivery(
  id: number,
  clientId?: string,
): Promise<Delivery> {
  const { data } = await api.get<Delivery>(
    `/deliveries/${id}/`,
    clientId ? { headers: { "X-HookRelay-Client": clientId } } : undefined,
  );
  return data;
}

export async function getDeliveryAttempts(
  id: number,
  clientId?: string,
): Promise<DeliveryAttempt[]> {
  const { data } = await api.get<DeliveryAttempt[]>(
    `/deliveries/${id}/attempts/`,
    clientId ? { headers: { "X-HookRelay-Client": clientId } } : undefined,
  );
  return data;
}

export async function retryDelivery(
  id: number,
  clientId: string,
): Promise<RetryDeliveryResponse> {
  const { data } = await api.post<RetryDeliveryResponse>(
    `/deliveries/${id}/retry/`,
    undefined,
    { headers: { "X-HookRelay-Client": clientId } },
  );
  return data;
}
