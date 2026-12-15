export type CommunityInviteRestriction = {
  source: "join_response" | "guild_settings" | "legacy_result";
  detectedAt: string;
  discordCode?: number;
  httpStatus?: number;
  invitesDisabled?: boolean;
  invitesDisabledUntil?: string;
  added?: number;
  configuredDelay?: number;
  speedProfile?: string;
};
export const COMMUNITY_INVITE_RESTRICTION_DETAILS_PATTERN: string;
export function isDiscordGuildInviteLimited(value: unknown): boolean;
export function getCommunityInviteRestrictionFailures(order: unknown): unknown[];
export function captureCommunityInviteRestriction(input?: {
  result?: { payload?: { code?: unknown }; response?: { status?: unknown }; details?: unknown };
  guild?: { features?: unknown; incidents_data?: { invites_disabled_until?: unknown } };
  legacy?: boolean;
  added?: number;
  delay?: number;
  speedProfile?: string;
}, now?: number): CommunityInviteRestriction;
export type CommunityInviteRestrictionCopy = { title: string; details: string; action: string; guidance: string };
export function getCommunityInviteRestrictionCopy(restriction?: CommunityInviteRestriction): CommunityInviteRestrictionCopy;
