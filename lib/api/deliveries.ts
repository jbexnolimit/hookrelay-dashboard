import { api } from "./client";
import type { Delivery } from "./types/delivery";

export async function getDeliveries(clientId?: string): Promise<Delivery[]> {
  const { data } = await api.get<Delivery[]>(
    "/deliveries/",
    clientId ? { headers: { "X-HookRelay-Client": clientId } } : undefined,
  );

  return data;
}