import { api } from "./client";
import type { HookEvent } from "./types/event";
import type { Delivery } from "./types/delivery";

export interface CreateEventPayload {
  event_type: string;
  payload: Record<string, unknown>;
  idempotency_key?: string;
}

export interface CreateEventResponse {
  message: string;
  idempotent_replay: boolean;
  event: HookEvent;
  deliveries: Delivery[];
}

export async function getEvents(clientId?: string): Promise<HookEvent[]> {
  const { data } = await api.get<HookEvent[]>(
    "/events/",
    clientId ? { headers: { "X-HookRelay-Client": clientId } } : undefined,
  );
  return data;
}

export async function getEvent(
  id: number,
  clientId?: string,
): Promise<HookEvent> {
  const { data } = await api.get<HookEvent>(
    `/events/${id}/`,
    clientId ? { headers: { "X-HookRelay-Client": clientId } } : undefined,
  );
  return data;
}

export async function getEventDeliveries(
  id: number,
  clientId?: string,
): Promise<Delivery[]> {
  const { data } = await api.get<Delivery[]>(
    `/events/${id}/deliveries/`,
    clientId ? { headers: { "X-HookRelay-Client": clientId } } : undefined,
  );
  return data;
}

export async function createEvent(
  payload: CreateEventPayload,
  clientId?: string,
): Promise<CreateEventResponse> {
  const { data } = await api.post<CreateEventResponse>(
    "/events/",
    payload,
    clientId
      ? { headers: { "X-HookRelay-Client": clientId } }
      : undefined,
  );
  return data;
}
