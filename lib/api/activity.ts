import { api } from "./client";
import type { DeliveryActivity } from "./types/activity";

export async function getDeliveryActivity(
  days: 7 | 14 | 30 = 7,
  clientId?: string,
): Promise<DeliveryActivity> {
  const { data } = await api.get<DeliveryActivity>("/analytics/activity/", {
    params: { days },
    ...(clientId ? { headers: { "X-HookRelay-Client": clientId } } : {}),
  });
  return data;
}
