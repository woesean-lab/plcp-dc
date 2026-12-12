export const COMMUNITY_INVITE_RESTRICTION_DETAILS_PATTERN = [
  "(^|[^0-9])400002([^0-9]|$)",
  "discord code[ ]+40069([^a-z0-9_]|$)",
  "access to inviting new users through invite links has been limited for this guild",
  "invites are currently paused for this server"
].join("|");

const restrictionDetails = new RegExp(COMMUNITY_INVITE_RESTRICTION_DETAILS_PATTERN, "i");

export function isDiscordGuildInviteLimited(value) {
  const payload = value?.payload && typeof value.payload === "object" ? value.payload : value;
  const code = Number(payload?.code ?? value?.code);
  const message = String(payload?.message ?? value?.message ?? value?.details ?? value?.discordError ?? "");
  return code === 400002 || code === 40069 || restrictionDetails.test(message);
}

export function getCommunityInviteRestrictionFailures(order) {
  if (order?.provider !== "community" || order.remainingTransfer || !Array.isArray(order.communityResults)
    || !["ERROR", "PARTIAL"].includes(String(order.status ?? "").toUpperCase())
    || (Number(order.amount) > 0 && Number(order.added ?? 0) >= Number(order.amount))) return [];

  const handledUsers = new Set(order.communityResults
    .filter(item => ["joined", "already_member", "pending_join"].includes(String(item?.state ?? "").toLowerCase()))
    .map(item => String(item?.discordUserId ?? "")));
  return order.communityResults.filter(item => {
    const userId = String(item?.discordUserId ?? "");
    if (!/^\d{17,20}$/.test(userId) || handledUsers.has(userId)
      || String(item.state ?? "").toLowerCase() !== "failed" || !isDiscordGuildInviteLimited(item)) return false;
    handledUsers.add(userId);
    return true;
  });
}

// Store evidence only: never include Discord response bodies, account IDs,
// credentials or diagnostic secrets in a restriction snapshot.
export function captureCommunityInviteRestriction({ result, guild, legacy = false, added, delay, speedProfile } = {}, now = Date.now()) {
  const legacyDetails = legacy ? String(result?.details ?? "") : "";
  const legacyCode = legacyDetails.match(/\bdiscord code\s+(400002|40069)\b/i)?.[1]
    ?? legacyDetails.match(/(?:^|[^0-9])(400002)(?:[^0-9]|$)/)?.[1];
  const code = Number(result?.payload?.code ?? legacyCode);
  const httpStatus = Number(result?.response?.status ?? legacyDetails.match(/\bHTTP\s+(\d{3})\b/i)?.[1]);
  const disabledUntil = Date.parse(String(guild?.incidents_data?.invites_disabled_until ?? ""));
  return {
    source: legacy ? "legacy_result" : result ? "join_response" : "guild_settings",
    detectedAt: new Date(now).toISOString(),
    ...(Number.isSafeInteger(code) && code > 0 ? { discordCode: code } : {}),
    ...(Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599 ? { httpStatus } : {}),
    ...(guild ? { invitesDisabled: Array.isArray(guild.features) && guild.features.includes("INVITES_DISABLED") } : {}),
    ...(Number.isFinite(disabledUntil) && disabledUntil > now ? { invitesDisabledUntil: new Date(disabledUntil).toISOString() } : {}),
    ...(Number.isFinite(added) ? { added } : {}),
    ...(Number.isFinite(delay) ? { configuredDelay: delay } : {}),
    ...(["safe", "balanced", "balanced2", "fast", "custom"].includes(speedProfile) ? { speedProfile } : {})
  };
}

export function communityInviteRestrictionSummary(restriction) {
  if (!restriction) return "Server restriction detected. Open order details to review.";
  const parts = [restriction.source === "guild_settings"
    ? restriction.invitesDisabled ? "Server invites are disabled" : "Server invite pause is active"
    : restriction.source === "legacy_result" ? "Restriction recorded in earlier delivery results" : "Discord rejected new member access"];
  if (Number.isSafeInteger(restriction.discordCode) && restriction.discordCode > 0) parts.push(`Discord ${restriction.discordCode}`);
  if (Number.isInteger(restriction.httpStatus) && restriction.httpStatus >= 100 && restriction.httpStatus <= 599) parts.push(`HTTP ${restriction.httpStatus}`);
  return parts.join(" · ");
}
