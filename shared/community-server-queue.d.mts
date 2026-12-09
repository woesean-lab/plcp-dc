export const COMMUNITY_SERVER_QUEUE_CODE: string;
export const COMMUNITY_SERVER_QUEUE_MESSAGE: string;
export function isCommunityServerQueued(order?: { provider?: unknown; status?: unknown; waitingCode?: unknown } | null): boolean;
