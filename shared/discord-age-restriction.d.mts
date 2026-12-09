export const DISCORD_AGE_RESTRICTION_MESSAGE: string;
export const DISCORD_AGE_RESTRICTION_UNKNOWN_MESSAGE: string;
export function describeDiscordAgeRestriction(guild?: { nsfw_level?: unknown; nsfw?: unknown } | null): { nsfwLevel: number | null; ageRestricted: boolean | null };
