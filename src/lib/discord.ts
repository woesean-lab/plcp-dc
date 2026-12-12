import { describeDiscordAgeRestriction } from "../../shared/discord-age-restriction.mjs";

export type DiscordGuildChecks = {
  ageRestricted: boolean | null;
  joinApplicationEnabled: boolean | null;
};

export interface DiscordGuildResolution {
  guildId: string;
  guildName?: string;
  approximateMemberCount?: number;
  bypassesJoinApplication?: boolean;
  nsfwLevel?: number | null;
  ageRestricted?: boolean | null;
  guildChecks?: DiscordGuildChecks;
}

const inviteResolutionCache = new Map<string, DiscordGuildResolution>();

export function isGuildId(value: string) {
  return /^\d{17,20}$/.test(value);
}

function normalizeGuildName(value: unknown) {
  const name = typeof value === "string" ? value.trim() : "";
  return name && name.toLowerCase() !== "anonymous" ? name : undefined;
}

export function extractDiscordInviteCode(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
    const hostname = url.hostname.replace(/^www\./i, "").toLowerCase();
    const segments = url.pathname.split("/").filter(Boolean);

    if (hostname === "discord.gg") {
      return segments[0] ?? null;
    }

    if (hostname === "discord.com" || hostname === "discordapp.com") {
      if (segments[0] === "invite") {
        return segments[1] ?? null;
      }
    }
  } catch {
    // Fall through to raw code handling.
  }

  if (/^[A-Za-z0-9_-]{3,}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

export async function resolveDiscordGuildInfo(
  value: string,
  { fresh = false, joinMethod, includeGuildChecks }: { fresh?: boolean; joinMethod?: "create_invite"; includeGuildChecks?: boolean } = {}
): Promise<DiscordGuildResolution> {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error("Server ID or Discord invite link is required.");
  }

  const inviteCode = isGuildId(trimmed) ? trimmed : extractDiscordInviteCode(trimmed);
  if (!inviteCode) {
    throw new Error("Enter a Discord server ID or invite link.");
  }

  const cached = inviteResolutionCache.get(inviteCode);
  if (cached && !fresh && !includeGuildChecks) {
    return cached;
  }

  let response: Response | null = null;
  try {
    response = await fetch("/api/discord/resolve", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: inviteCode, fresh, joinMethod, includeGuildChecks })
    });
  } catch {
    throw new Error("The server could not be reached. Please try again.");
  }

  const payload = (await response.json().catch(() => ({}))) as {
    guildId?: string;
    guildName?: string;
    approximateMemberCount?: number;
    bypassesJoinApplication?: boolean;
    nsfwLevel?: number | null;
    ageRestricted?: boolean | null;
    guildChecks?: DiscordGuildChecks;
    message?: string;
  };

  if (!response.ok) {
    throw new Error(payload.message ?? "Discord invite could not be resolved.");
  }

  const guildId = payload.guildId;
  if (!guildId) {
    throw new Error("That invite does not resolve to a Discord server ID.");
  }

  const resolution: DiscordGuildResolution = {
    guildId,
    ...describeDiscordAgeRestriction({ nsfw_level: payload.nsfwLevel, nsfw: payload.ageRestricted === true }),
    guildName: normalizeGuildName(payload.guildName),
    approximateMemberCount: typeof payload.approximateMemberCount === "number" ? payload.approximateMemberCount : undefined,
    bypassesJoinApplication: typeof payload.bypassesJoinApplication === "boolean" ? payload.bypassesJoinApplication : undefined
  };
  inviteResolutionCache.set(inviteCode, resolution);
  if (!includeGuildChecks) return resolution;

  const checks = payload.guildChecks;
  return {
    ...resolution,
    guildChecks: {
      ageRestricted: typeof checks?.ageRestricted === "boolean" ? checks.ageRestricted : null,
      joinApplicationEnabled: typeof checks?.joinApplicationEnabled === "boolean" ? checks.joinApplicationEnabled : null
    }
  };
}

export async function resolveDiscordGuildId(value: string) {
  const resolution = await resolveDiscordGuildInfo(value);
  return resolution.guildId;
}
