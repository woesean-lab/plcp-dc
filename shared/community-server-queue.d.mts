export const COMMUNITY_SERVER_QUEUE_CODE: string;
export const COMMUNITY_SERVER_QUEUE_MESSAGE: string;
export const COMMUNITY_INVITE_CHECK_RATE_LIMITED_CODE: string;
export function isCommunityServerQueued(order?: { provider?: unknown; status?: unknown; waitingCode?: unknown } | null): boolean;
export function canRecoverCreateInviteFromStoredGuild(order?: { provider?: unknown; status?: unknown; joinMethod?: unknown; serverId?: unknown } | null): boolean;
