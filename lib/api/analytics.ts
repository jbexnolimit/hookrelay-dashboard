import { api } from "./client";
import type { AnalyticsSummary } from "./types/analytics";

export async function getAnalyticsSummary(
  clientId?: string,
): Promise<AnalyticsSummary> {
  const { data } = await api.get<AnalyticsSummary>(
    "/analytics/summary/",
    clientId ? { headers: { "X-HookRelay-Client": clientId } } : undefined,
  );

  return data;
}