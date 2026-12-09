export const DISCORD_AGE_RESTRICTION_MESSAGE = "This server is age-restricted (18+). Accounts that do not meet Discord's age requirements may be unable to join or boost.";
export const DISCORD_AGE_RESTRICTION_UNKNOWN_MESSAGE = "Discord did not return this server's age-restriction status. Account eligibility could not be checked.";

export function describeDiscordAgeRestriction(guild) {
  const level = guild?.nsfw_level;
  if (Number.isInteger(level) && level >= 0 && level <= 3) {
    return { nsfwLevel: level, ageRestricted: level === 1 || level === 3 };
  }
  // The deprecated field is useful only when the newer level is absent.
  if (guild?.nsfw === true) return { nsfwLevel: null, ageRestricted: true };
  return { nsfwLevel: null, ageRestricted: null };
}
