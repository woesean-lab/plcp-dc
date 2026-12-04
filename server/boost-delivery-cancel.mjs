// Late delivery/history writes may update results, but cannot restart cancelled work.
export const BOOST_DELIVERY_CANCEL_SAVE_SQL = `CASE
  WHEN tracked_orders.payload->>'provider' = 'dcord'
    AND tracked_orders.payload->>'deliveryCancelled' = 'true'
  THEN jsonb_build_object('deliveryCancelled', true, 'status', 'ERROR',
    'providerStatus', 'cancelled', 'deliveryPaused', false,
    'autoResumeDisabled', true, 'autoReplaceStopped', 'delivery_cancelled',
    'nextRetryAt', NULL, 'cancelledAt', tracked_orders.payload->'cancelledAt',
    'details', tracked_orders.payload->'details')
  ELSE '{}'::jsonb END`;

export function cancelledBoostDelivery(order) {
  return { ...order, status: "ERROR", deliveryCancelled: true, deliveryPaused: false,
    providerStatus: "cancelled", autoResumeDisabled: true, autoReplaceStopped: "delivery_cancelled",
    nextRetryAt: null, cancelledAt: order.cancelledAt || new Date().toISOString(),
    details: "Delivery cancelled. No new accounts will be submitted. Previously accepted tasks may still finish at the provider." };
}
