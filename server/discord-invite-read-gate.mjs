import { createHash } from "node:crypto";

const maxCachedReads = 512;
const successfulReadTtlMs = 1_000;
const unknownInviteTtlMs = 60_000;
const cloudflareIpBlockCodes = new Set([1006, 1007, 1008, 1106]);

export const DISCORD_INVITE_COOLDOWN_STORAGE_SQL = `
  CREATE TABLE IF NOT EXISTS discord_invite_auth_cooldowns (
    scope_key TEXT PRIMARY KEY,
    limited_until TIMESTAMPTZ NOT NULL,
    details JSONB NOT NULL
  );
  DELETE FROM discord_invite_auth_cooldowns WHERE limited_until <= NOW();
`;

function readHeader(response, name) {
  return response?.headers?.get?.(name) ?? response?.headers?.[name] ?? null;
}

function parseSeconds(value) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

function authorizationScopeKey(authorization) {
  return createHash("sha256").update(authorization ?? "").digest("hex");
}

function normalizeDiscordScope(value) {
  return ["user", "global", "shared"].includes(value) ? value : null;
}

function normalizeCloudflareErrorCode(value) {
  return Number.isInteger(value) && value >= 1000 && value <= 1999 ? value : undefined;
}

function safeRateLimitSignals(details) {
  const signals = {};
  for (const key of ["discordGlobalHeader", "discordGlobalBody", "nonJsonResponse"]) {
    if (typeof details?.[key] === "boolean") signals[key] = details[key];
  }
  if (Number.isSafeInteger(details?.discordCode) && details.discordCode >= 0) signals.discordCode = details.discordCode;
  if (["json", "html", "other"].includes(details?.responseType)) signals.responseType = details.responseType;
  if (typeof details?.cloudflareRay === "string" && /^[a-f0-9]{16,32}(?:-[a-z]{3})?$/i.test(details.cloudflareRay)) {
    signals.cloudflareRay = details.cloudflareRay;
  }
  const code = normalizeCloudflareErrorCode(details?.cloudflareErrorCode);
  if (code !== undefined) signals.cloudflareErrorCode = code;
  if (details?.responseType === "html" && details.nonJsonResponse === true
    && (details.cloudflareHtmlErrorCode === 1015 || cloudflareIpBlockCodes.has(details.cloudflareHtmlErrorCode))) {
    signals.cloudflareHtmlErrorCode = details.cloudflareHtmlErrorCode;
  }
  if (details?.cloudflareErrorOrigin === true) signals.cloudflareErrorOrigin = true;
  if (details?.cloudflareErrorCodeConflict === true) signals.cloudflareErrorCodeConflict = true;
  return signals;
}

function upstreamRateLimitSignals({ response, payload, nonJsonResponse, cloudflareHtmlErrorCode }) {
  const globalHeader = String(readHeader(response, "x-ratelimit-global") ?? "").trim().toLowerCase();
  const contentType = String(readHeader(response, "content-type") ?? "").split(";", 1)[0].trim().toLowerCase();
  const responseType = !contentType ? undefined : contentType === "application/json" || contentType.endsWith("+json")
    ? "json" : ["text/html", "application/xhtml+xml"].includes(contentType) ? "html" : "other";
  const cloudflareType = String(readHeader(response, "cf-error-type") ?? "").trim();
  const cloudflareResponse = payload?.cloudflare_error === true;
  const cloudflareHeaderCode = /^1\d{3}$/.test(cloudflareType) ? Number(cloudflareType) : undefined;
  const cloudflareBodyCode = cloudflareResponse ? normalizeCloudflareErrorCode(payload.error_code) : undefined;

  return safeRateLimitSignals({
    discordGlobalHeader: globalHeader === "true" ? true : globalHeader === "false" ? false : undefined,
    discordGlobalBody: payload?.global,
    discordCode: payload?.code,
    responseType,
    nonJsonResponse,
    cloudflareRay: readHeader(response, "cf-ray"),
    cloudflareErrorCode: cloudflareHeaderCode ?? cloudflareBodyCode,
    cloudflareHtmlErrorCode,
    cloudflareErrorOrigin: Boolean(String(readHeader(response, "cf-error-origin") ?? "").trim()) || cloudflareResponse,
    cloudflareErrorCodeConflict: cloudflareHeaderCode !== undefined && cloudflareBodyCode !== undefined
      && cloudflareHeaderCode !== cloudflareBodyCode
  });
}

function rateLimitKind(details) {
  const { scope, discordGlobalHeader, discordGlobalBody, cloudflareErrorCode, cloudflareHtmlErrorCode } = details;
  const global = [scope === "global" ? true : undefined, discordGlobalHeader, discordGlobalBody];
  const signalsGlobal = global.includes(true);
  const signalsRoute = scope === "user" || scope === "shared";
  const cloudflareCode = cloudflareErrorCode ?? cloudflareHtmlErrorCode;
  const signalsCloudflare = cloudflareCode !== undefined || details.cloudflareErrorOrigin === true;

  if (details.cloudflareErrorCodeConflict || (signalsGlobal && (signalsRoute || global.includes(false)))
    || (signalsCloudflare && (signalsGlobal || signalsRoute))
    || (cloudflareErrorCode !== undefined && cloudflareHtmlErrorCode !== undefined && cloudflareErrorCode !== cloudflareHtmlErrorCode)) {
    return "conflicting";
  }

  if (cloudflareIpBlockCodes.has(cloudflareCode)) return "cloudflare-ip-block";
  if (cloudflareCode === 1015) return "cloudflare-rate-limit";
  if (signalsCloudflare) return "cloudflare-error";
  if (signalsGlobal) return details.authentication === "anonymous" ? "discord-global-ip" : "discord-global-authenticated";
  if (scope === "user") return "discord-user";
  if (scope === "shared") return "discord-shared";
  return "unknown";
}

function reportUpstream(observer, details) {
  try {
    observer?.({ ...details });
  } catch {
    // An observation must not change the response or its cooldown.
  }
}

function savedCooldownDetails(row) {
  const details = row.details;
  const receivedAt = typeof details?.receivedAt === "string" ? Date.parse(details.receivedAt) : NaN;
  const cooldown = {
    authentication: "authenticated",
    upstreamStatus: details?.upstreamStatus === 429 ? 429 : null,
    scope: normalizeDiscordScope(details?.scope),
    receivedAt: Number.isFinite(receivedAt) ? new Date(receivedAt).toISOString() : null,
    retryAt: new Date(row.limited_until).toISOString(),
    retryAfterHeaderSeconds: parseSeconds(details?.retryAfterHeaderSeconds),
    retryAfterBodySeconds: parseSeconds(details?.retryAfterBodySeconds),
    resetAfterSeconds: parseSeconds(details?.resetAfterSeconds),
    resetEpochSeconds: parseSeconds(details?.resetEpochSeconds),
    ...safeRateLimitSignals(details)
  };
  if (cooldown.upstreamStatus === 429) cooldown.rateLimitKind = rateLimitKind(cooldown);
  return cooldown;
}

export function discordInviteCooldownUntil(response, payload, now = Date.now()) {
  const rateLimited = response?.status === 429;
  if (!rateLimited && parseSeconds(readHeader(response, "x-ratelimit-remaining")) !== 0) return 0;

  const serverDate = Date.parse(readHeader(response, "date"));
  const reference = Number.isFinite(serverDate) ? serverDate : now;
  const deadlineAfter = seconds => Math.min(8.64e15, now + Math.max(1, Math.ceil(seconds * 1_000)));
  if (rateLimited) {
    const retryHeader = readHeader(response, "retry-after");
    const retryDate = Number.isNaN(Number(retryHeader)) ? Date.parse(retryHeader) : NaN;
    const headerSeconds = Number.isFinite(retryDate)
      ? Math.max(0, (retryDate - reference) / 1_000)
      : parseSeconds(retryHeader);
    const explicitWaits = [parseSeconds(payload?.retry_after), headerSeconds].filter(value => value !== null);
    if (explicitWaits.length) return deadlineAfter(Math.max(...explicitWaits));
  }

  const resetAfter = parseSeconds(readHeader(response, "x-ratelimit-reset-after"));
  if (resetAfter !== null) return deadlineAfter(resetAfter);
  const reset = parseSeconds(readHeader(response, "x-ratelimit-reset"));
  if (reset !== null) return deadlineAfter(Math.max(0, reset - reference / 1_000));
  return rateLimited ? deadlineAfter(60) : 0;
}

export function createDiscordInviteRateLimitError(until, now = Date.now()) {
  const retryAfterSeconds = Math.max(1, Math.ceil((until - now) / 1_000));
  const totalMinutes = Math.ceil(retryAfterSeconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const duration = retryAfterSeconds < 60 ? `${retryAfterSeconds}s`
    : [hours && `${hours}h`, minutes && `${minutes}m`].filter(Boolean).join(" ");
  return Object.assign(new Error(`Discord is rate limiting invite checks. Try again in ${duration}.`),
    { statusCode: 429, retryAfterSeconds, expose: true });
}

export function createDiscordInviteReadGate({ now = Date.now, pool = null, onUpstreamRateLimit, onUpstreamIpBlock } = {}) {
  const cache = new Map();
  const pending = new Map();
  const scopes = new Map();

  async function readSavedCooldown(scopeKey, readAt) {
    const { rows } = await pool.query(
      `SELECT limited_until, details FROM discord_invite_auth_cooldowns
       WHERE scope_key = $1 AND limited_until > $2`,
      [scopeKey, new Date(readAt)]
    );
    const row = rows[0];
    return row && new Date(row.limited_until).getTime() > readAt ? row : null;
  }

  return {
    async readAuthenticatedCooldown(botToken) {
      const token = typeof botToken === "string" ? botToken.trim() : "";
      if (!pool || !token) return null;
      const row = await readSavedCooldown(authorizationScopeKey(`Bot ${token}`), now());
      return row ? savedCooldownDetails(row) : null;
    },

    async read(pathname, init, perform) {
      const match = String(pathname).match(/^\/*invites\/([^/?#]+)(?:\?([^#]*))?$/);
      if (!match || String(init?.method ?? "GET").toUpperCase() !== "GET") return perform(pathname);

      const headers = new Headers(init?.headers);
      const authorization = headers.get("authorization");
      const scopeKey = authorizationScopeKey(authorization);
      const params = new URLSearchParams(match[2]);
      params.set("with_counts", "true");
      params.sort();
      const canonicalPath = `invites/${match[1]}?${params}`;
      const cacheKey = `${scopeKey}:${canonicalPath}`;
      const readAt = now();
      const cached = cache.get(cacheKey);
      if (cached?.expiresAt > readAt) return cached.value;
      if (cached) cache.delete(cacheKey);

      const existing = pending.get(cacheKey);
      if (existing) return existing;

      let scope = scopes.get(scopeKey);
      if (!scope) {
        for (const [key, current] of scopes) {
          if (current.activeReads === 0 && current.limitedUntil <= readAt) scopes.delete(key);
        }
        scope = { tail: Promise.resolve(), limitedUntil: 0, activeReads: 0 };
        scopes.set(scopeKey, scope);
      }

      const work = scope.tail.then(async () => {
        if (pool && authorization && scope.limitedUntil <= now()) {
          const row = await readSavedCooldown(scopeKey, now());
          if (row) {
            scope.limitedUntil = new Date(row.limited_until).getTime();
            scope.cooldown = row.details;
          }
        }
        const startedAt = now();
        if (scope.limitedUntil > startedAt) {
          const error = createDiscordInviteRateLimitError(scope.limitedUntil, startedAt);
          error.inviteCooldown = scope.cooldown;
          throw error;
        }

        const value = await perform(canonicalPath, true);
        const receivedAt = now();
        if (value.response.status === 403 && onUpstreamIpBlock) {
          const details = {
            authentication: authorization ? "authenticated" : "anonymous",
            upstreamStatus: 403,
            scope: normalizeDiscordScope(readHeader(value.response, "x-ratelimit-scope")),
            receivedAt: new Date(receivedAt).toISOString(),
            ...upstreamRateLimitSignals(value)
          };
          if (rateLimitKind(details) === "cloudflare-ip-block") {
            reportUpstream(onUpstreamIpBlock, { ...details, rateLimitKind: "cloudflare-ip-block" });
          }
        }
        scope.limitedUntil = discordInviteCooldownUntil(value.response, value.payload, receivedAt);
        scope.cooldown = null;
        if (scope.limitedUntil > receivedAt) {
          const upstreamRateLimited = value.response.status === 429;
          scope.cooldown = {
            authentication: authorization ? "authenticated" : "anonymous",
            upstreamStatus: value.response.status,
            scope: normalizeDiscordScope(readHeader(value.response, "x-ratelimit-scope")),
            receivedAt: new Date(receivedAt).toISOString(),
            retryAt: new Date(scope.limitedUntil).toISOString(),
            retryAfterHeaderSeconds: parseSeconds(readHeader(value.response, "retry-after")),
            retryAfterBodySeconds: parseSeconds(value.payload?.retry_after),
            resetAfterSeconds: parseSeconds(readHeader(value.response, "x-ratelimit-reset-after")),
            resetEpochSeconds: parseSeconds(readHeader(value.response, "x-ratelimit-reset")),
            ...(upstreamRateLimited ? upstreamRateLimitSignals(value) : {})
          };
          if (upstreamRateLimited) scope.cooldown.rateLimitKind = rateLimitKind(scope.cooldown);
          if (pool && authorization && upstreamRateLimited) {
            await pool.query(
              `INSERT INTO discord_invite_auth_cooldowns (scope_key, limited_until, details)
               VALUES ($1, $2, $3::jsonb)
               ON CONFLICT (scope_key) DO UPDATE SET limited_until = EXCLUDED.limited_until, details = EXCLUDED.details
               WHERE discord_invite_auth_cooldowns.limited_until < EXCLUDED.limited_until`,
              [scopeKey, new Date(scope.limitedUntil), JSON.stringify(scope.cooldown)]
            ).catch(error => console.error("Could not persist Discord invite cooldown:", error instanceof Error ? error.message : error));
          }
          if (upstreamRateLimited) reportUpstream(onUpstreamRateLimit, scope.cooldown);
        }
        const unknownInvite = value.response.status === 404 && value.payload?.code === 10006;
        if (value.response.ok || unknownInvite) {
          const ttl = value.response.ok ? successfulReadTtlMs : unknownInviteTtlMs;
          cache.set(cacheKey, { value, expiresAt: receivedAt + ttl });
          if (cache.size > maxCachedReads) cache.delete(cache.keys().next().value);
        }
        return value;
      });
      scope.activeReads += 1;
      scope.tail = work.then(() => {}, () => {});
      pending.set(cacheKey, work);
      try {
        return await work;
      } finally {
        pending.delete(cacheKey);
        scope.activeReads -= 1;
        if (scope.activeReads === 0 && scope.limitedUntil <= now()) scopes.delete(scopeKey);
      }
    }
  };
}
