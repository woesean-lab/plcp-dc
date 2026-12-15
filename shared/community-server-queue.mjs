export const COMMUNITY_SERVER_QUEUE_CODE = "server_order_queue";
export const COMMUNITY_SERVER_QUEUE_MESSAGE = "Another member order is active for this server. This order will continue automatically after it finishes.";
export const COMMUNITY_INVITE_CHECK_RATE_LIMITED_CODE = "discord_invite_check_rate_limited";
export function isCommunityServerQueued(order) {
  return order?.provider === "community" && order.waitingCode === COMMUNITY_SERVER_QUEUE_CODE
    && String(order.status ?? "").toUpperCase() === "WAITING";
}

export function canRecoverBotOrderFromStoredGuild(order) {
  return order?.provider === "community" && order.status === "RECOVERING"
    && ["create_invite", "experimental_join"].includes(order.joinMethod)
    && /^\d{17,20}$/.test(String(order.serverId ?? "").trim());
}
