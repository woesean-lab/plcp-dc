export const COMMUNITY_SERVER_QUEUE_CODE = "server_order_queue";
export const COMMUNITY_SERVER_QUEUE_MESSAGE = "Another member order is active for this server. This order will continue automatically after it finishes.";
export function isCommunityServerQueued(order) {
  return order?.provider === "community" && order.waitingCode === COMMUNITY_SERVER_QUEUE_CODE
    && String(order.status ?? "").toUpperCase() === "WAITING";
}
