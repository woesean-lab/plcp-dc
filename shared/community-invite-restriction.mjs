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

export function getCommunityInviteRestrictionCopy(restriction) {
  const settings = restriction?.source === "guild_settings";
  const code = restriction?.discordCode;
  const httpStatus = restriction?.httpStatus;
  const evidence = settings ? "Reported by Discord server settings"
    : restriction?.source === "legacy_result" ? "Recorded in earlier delivery results"
    : restriction?.source === "join_response" ? "Discord rejected a member join"
    : "The cause needs review";
  const parts = [evidence];
  if (Number.isSafeInteger(code) && code > 0) parts.push(`Discord ${code}`);
  if (Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599) parts.push(`HTTP ${httpStatus}`);
  const details = parts.join(" · ");

  if (settings && restriction.invitesDisabled === true) {
    return {
      title: "Server invite links disabled", details, action: "Recheck invite status",
      guidance: "Enable invites in Discord server settings, then check again to resume delivery."
    };
  }
  if ((settings && restriction.invitesDisabledUntil) || code === 40069) {
    return {
      title: "Server invite links paused", details, action: "Recheck invite status",
      guidance: "Wait for the invite pause to end or lift it in Discord, then check again to resume delivery."
    };
  }
  if (restriction?.source === "join_response" || code === 400002) {
    return {
      title: "New member access restricted", details, action: "Recheck member access",
      guidance: "Review the server’s restrictions on new members, then recheck access to resume delivery."
    };
  }
  return {
    title: "Server access needs review", details, action: "Check server access",
    guidance: "Check whether the server is accepting new members, then retry delivery."
  };
}
