import { createHash } from "node:crypto";

const maxCachedReads = 512;
const successfulReadTtlMs = 1_000;
const unknownInviteTtlMs = 60_000;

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

export function createDiscordInviteReadGate({ now = Date.now, pool = null } = {}) {
  const cache = new Map();
  const pending = new Map();
  const scopes = new Map();

  return {
    async read(pathname, init, perform) {
      const match = String(pathname).match(/^\/*invites\/([^/?#]+)(?:\?([^#]*))?$/);
      if (!match || String(init?.method ?? "GET").toUpperCase() !== "GET") return perform(pathname);

      const headers = new Headers(init?.headers);
      const authorization = headers.get("authorization");
      const scopeKey = createHash("sha256").update(authorization ?? "").digest("hex");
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
          const { rows } = await pool.query(
            `SELECT limited_until, details FROM discord_invite_auth_cooldowns
             WHERE scope_key = $1 AND limited_until > $2`,
            [scopeKey, new Date(now())]
          );
          if (rows[0]) {
            scope.limitedUntil = new Date(rows[0].limited_until).getTime();
            scope.cooldown = rows[0].details;
          }
        }
        const startedAt = now();
        if (scope.limitedUntil > startedAt) {
          const error = createDiscordInviteRateLimitError(scope.limitedUntil, startedAt);
          error.inviteCooldown = scope.cooldown;
          throw error;
        }

        const value = await perform(canonicalPath);
        const receivedAt = now();
        scope.limitedUntil = discordInviteCooldownUntil(value.response, value.payload, receivedAt);
        scope.cooldown = null;
        if (scope.limitedUntil > receivedAt) {
          const discordScope = readHeader(value.response, "x-ratelimit-scope");
          scope.cooldown = {
            authentication: authorization ? "authenticated" : "anonymous",
            upstreamStatus: value.response.status,
            scope: ["user", "global", "shared"].includes(discordScope) ? discordScope : null,
            receivedAt: new Date(receivedAt).toISOString(),
            retryAt: new Date(scope.limitedUntil).toISOString(),
            retryAfterHeaderSeconds: parseSeconds(readHeader(value.response, "retry-after")),
            retryAfterBodySeconds: parseSeconds(value.payload?.retry_after),
            resetAfterSeconds: parseSeconds(readHeader(value.response, "x-ratelimit-reset-after")),
            resetEpochSeconds: parseSeconds(readHeader(value.response, "x-ratelimit-reset"))
          };
          if (pool && authorization && value.response.status === 429) {
            await pool.query(
              `INSERT INTO discord_invite_auth_cooldowns (scope_key, limited_until, details)
               VALUES ($1, $2, $3::jsonb)
               ON CONFLICT (scope_key) DO UPDATE SET limited_until = EXCLUDED.limited_until, details = EXCLUDED.details
               WHERE discord_invite_auth_cooldowns.limited_until < EXCLUDED.limited_until`,
              [scopeKey, new Date(scope.limitedUntil), JSON.stringify(scope.cooldown)]
            ).catch(error => console.error("Could not persist Discord invite cooldown:", error instanceof Error ? error.message : error));
          }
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
