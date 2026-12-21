export type DeliveryActivityRange = 7 | 14 | 30;

export const queryKeys = {
  endpointDeliveryCounts: (clientId: string | null) =>
    ["endpoint-delivery-counts", clientId] as const,
  endpointDeliveryCountsPrefix: (clientId: string | null) =>
    ["endpoint-delivery-counts", clientId] as const,
  deliveryActivity: (clientId: string | null, days: DeliveryActivityRange = 7) =>
    ["delivery-activity", clientId, days] as const,
  deliveryActivityPrefix: (clientId: string | null) =>
    ["delivery-activity", clientId] as const,
};
