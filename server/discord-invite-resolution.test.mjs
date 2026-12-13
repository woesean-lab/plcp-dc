import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createDiscordInviteReadGate, createDiscordInviteRateLimitError, discordInviteCooldownUntil } from "./discord-invite-read-gate.mjs";
import { readDiscordInviteErrorBody } from "./discord-invite-error-body.mjs";
import { describeDiscordAgeRestriction } from "../shared/discord-age-restriction.mjs";

const source = ts.createSourceFile("index.mjs", fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const statements = source.statements;
const declaration = name => statements.find(node => (ts.isFunctionDeclaration(node) && node.name?.text === name)
  || (ts.isVariableStatement(node) && node.declarationList.declarations.some(item => item.name.getText(source) === name))).getText(source);
const appCall = (method, matches) => statements.find(node => ts.isExpressionStatement(node) && ts.isCallExpression(node.expression)
  && node.expression.expression.getText(source) === `app.${method}` && matches(node.expression.arguments)).getText(source);
const resolverSource = [
  "discordInviteResolutionCache", "discordInviteResolutionPending", "discordInviteResolutionCacheTtlMs",
  "discordInviteResolutionStaleTtlMs", "discordInviteNotFoundTtlMs", "discordInviteReadGate", "discordInviteRateLimitedUntil",
  "DISCORD_INVITE_FLAG_APPLICATION_BYPASS", "isDiscordGuildId", "extractDiscordInviteCode", "normalizeDiscordGuildName", "hashToken",
  "resolveDiscordInviteWithBot", "createDiscordInviteNotFoundError", "persistDiscordInviteResolution",
  "isVerifiedDiscordInviteResolution", "resolveDiscordInvite", "resolveCreateInviteOrderTarget",
  "resolveDiscordInviteFromWebPage", "readDiscordOrderGuild", "checkDiscordOrderAgeRestriction", "hasCommunityApplyToJoin", "requestDiscord"
].map(declaration).join("\n") + "\n"
  + appCall("post", args => args[0]?.text === "/api/discord/resolve") + "\n"
  + appCall("use", args => args[0]?.parameters?.length === 4);

const startedAt = Date.parse("2026-12-12T00:00:00Z");
const guild = { id: "111111111111111111", name: "Example", nsfw_level: 0 };
const apiBase = "https://discord.com/api/v10";

function fakeStorage() {
  const cache = new Map();
  const state = { now: startedAt, limitedUntil: 0, cooldownWrites: 0, cache };
  const result = row => row ? { rowCount: 1, rows: [row] } : { rowCount: 0, rows: [] };
  const query = async (sql, args) => {
    if (sql.includes("pg_advisory_lock") && state.beforeInviteLock) {
      const beforeLock = state.beforeInviteLock;
      state.beforeInviteLock = null;
      await beforeLock();
    }
    if (sql.includes("pg_advisory_") || sql.includes("FROM tracked_orders")) return result();
    if (sql.includes("FROM discord_invite_resolution_cache")) return result(cache.get(args[0]));
    if (sql.includes("INSERT INTO discord_invite_resolution_cache")) {
      const [code, payload, expires_at, stale_until] = args;
      cache.set(code, { payload: JSON.parse(payload), expires_at, stale_until });
      return result();
    }
    if (sql.includes("FROM discord_invite_resolution_state")) {
      return result({ rate_limited_until: new Date(state.limitedUntil), retry_after_ms: Math.max(0, state.limitedUntil - state.now) });
    }
    if (sql.includes("INSERT INTO discord_invite_resolution_state") || sql.includes("UPDATE discord_invite_resolution_state")) {
      const until = typeof args[0] === "number" ? state.now + args[0] : +args[0];
      state.limitedUntil = Math.max(state.limitedUntil, until);
      state.cooldownWrites += 1;
      return result();
    }
    assert.fail(`Unexpected database query: ${sql}`);
  };
  return { state, pool: { query, connect: async () => ({ query, release() {} }) } };
}

function reply(status, payload, headers) {
  return Response.json(payload, { status, headers });
}

function fixture(storage = fakeStorage(), { botToken = "", verifierToken, responses = [] } = {}) {
  const { state, pool } = storage;
  const calls = [];
  const upstreamRateLimits = [];
  const upstreamIpBlocks = [];
  let preview, errorHandler;
  const scope = {
    URL, AbortSignal, crypto, pool, inviteCooldownPool: pool, describeDiscordAgeRestriction, discordApiBase: apiBase,
    Date: class extends Date { static now() { return state.now; } },
    createDiscordInviteReadGate: () => createDiscordInviteReadGate({
      now: () => state.now,
      onUpstreamRateLimit: details => upstreamRateLimits.push(details),
      onUpstreamIpBlock: details => upstreamIpBlocks.push(details)
    }),
    readDiscordInviteErrorBody,
    createDiscordInviteRateLimitError: (until, now = state.now) => createDiscordInviteRateLimitError(until, now),
    discordInviteCooldownUntil: (response, payload, now = state.now) => discordInviteCooldownUntil(response, payload, now),
    getCommunityOAuthConfig: async () => ({ botToken }),
    inviteVerificationBotSettings: { resolve: async (base = { botToken }) => verifierToken ? { ...base, botToken: verifierToken } : base },
    fetch: async (url, init) => {
      calls.push({ url, authorization: new Headers(init.headers).get("authorization") });
      assert.ok(responses.length, `Unexpected Discord request: ${url}`);
      return responses.shift();
    },
    setTimeout: () => assert.fail("A rate-limited invite request must not retry"),
    requireSession() {},
    app: { post(_path, _auth, handler) { preview = handler; }, use(handler) { errorHandler = handler; } },
    console: { error() {} }
  };
  vm.runInNewContext(resolverSource, scope);
  return {
    calls,
    upstreamRateLimits,
    upstreamIpBlocks,
    resolve: (code, options) => scope.resolveDiscordInvite(code, options),
    checkAge: code => scope.checkDiscordOrderAgeRestriction(code),
    async preview(value, fresh = false, joinMethod, includeGuildChecks = false) {
      const req = { body: { value, fresh, joinMethod, includeGuildChecks } };
      const res = { statusCode: 200, headers: {}, status(code) { this.statusCode = code; return this; },
        set(name, value) { this.headers[name] = value; return this; }, json(body) { this.body = body; return this; } };
      await preview(req, res, error => errorHandler(error, req, res, () => {}));
      return res;
    }
  };
}

test("a real invite 429 records its HTML error marker and honors Retry-After without another upstream call", async () => {
  const html = '<html><head><title>Access denied | discord.com used Cloudflare to restrict access</title></head><body><div id="cf-error-details"><h1><span data-translate="error">Error</span><span>1015</span></h1><p>You are being rate limited</p><p>Private response text</p></div></body></html>';
  const f = fixture(fakeStorage(), { botToken: "example", responses: [new Response(html, {
    status: 429, headers: { "Content-Type": "text/html", "Retry-After": "3600", "CF-Ray": "a691325d3b1bfbe7-AMS" }
  })] });

  const first = await f.preview("limited-first", true, "create_invite");
  const second = await f.preview("limited-second", true, "create_invite");
  assert.equal(first.statusCode, 429);
  assert.equal(second.statusCode, 429);
  assert.equal(first.headers["Retry-After"], "3600");
  assert.equal(f.calls.length, 1);
  assert.equal(f.upstreamRateLimits.length, 1);
  assert.equal(f.upstreamRateLimits[0].cloudflareHtmlErrorCode, 1015);
  assert.equal(f.upstreamRateLimits[0].rateLimitKind, "cloudflare-rate-limit");
  assert.doesNotMatch(JSON.stringify(f.upstreamRateLimits), /Private response text|limited-first|example/);
});

test("an explicit Cloudflare IP-block page on invite HTTP 403 is logged without recording a 429", async () => {
  const html = '<html><body><div id="cf-error-details"><h1><span data-translate="error">Error</span><span>1006</span></h1></div></body></html>';
  const f = fixture(fakeStorage(), { botToken: "example", responses: [
    new Response(html, { status: 403, headers: { "Content-Type": "text/html" } }),
    reply(200, { guild })
  ] });

  assert.equal((await f.resolve("ip-blocked", { botToken: "example" })).guildId, guild.id);
  assert.equal(f.upstreamRateLimits.length, 0);
  assert.equal(f.upstreamIpBlocks.length, 1);
  assert.equal(f.upstreamIpBlocks[0].upstreamStatus, 403);
  assert.equal(f.upstreamIpBlocks[0].cloudflareHtmlErrorCode, 1006);
  assert.equal(f.upstreamIpBlocks[0].rateLimitKind, "cloudflare-ip-block");
});

test("anonymous cooldown persists with fractional precision and stops requests from another replica", async () => {
  const storage = fakeStorage();
  const first = fixture(storage, { responses: [reply(429, { retry_after: 1_337.25 })] });
  await assert.rejects(first.resolve("first", { allowWebFallback: true }), { statusCode: 429, retryAfterSeconds: 1338 });
  assert.deepEqual(first.calls, [{ url: `${apiBase}/invites/first?with_counts=true`, authorization: null }]);
  assert.equal(storage.state.limitedUntil, startedAt + 1_337_250);
  assert.equal(storage.state.cooldownWrites, 1);

  const replica = fixture(storage);
  const blocked = await replica.preview("second");
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.headers["Retry-After"], "1338");
  assert.equal(blocked.body.retryAfterSeconds, 1338);
  assert.deepEqual(replica.calls, []);
  assert.equal(storage.state.cooldownWrites, 1);

  storage.state.now = storage.state.limitedUntil;
  const available = fixture(storage, { responses: [reply(200, { guild })] });
  assert.equal((await available.preview("second")).body.guildId, guild.id);
  assert.equal(available.calls.length, 1);
});

test("an authenticated preview can resolve while the shared anonymous bucket is cooling down", async () => {
  const storage = fakeStorage();
  storage.state.limitedUntil = startedAt + 78_155_000;
  const isolated = fixture(storage, { botToken: "example", responses: [reply(200, { guild })] });
  await assert.rejects(isolated.resolve("public"), { statusCode: 429, retryAfterSeconds: 78155 });

  const preview = await isolated.preview("authenticated");
  assert.equal(preview.statusCode, 200);
  assert.equal(preview.body.guildId, guild.id);
  assert.deepEqual(isolated.calls, [{ url: `${apiBase}/invites/authenticated?with_counts=true`, authorization: "Bot example" }]);
  assert.equal(storage.state.cooldownWrites, 0);
});

test("a confirmed unknown bot invite is persisted and prevents a public fallback", async () => {
  const storage = fakeStorage();
  const first = fixture(storage, { botToken: "example", responses: [reply(404, { code: 10006 })] });
  assert.equal((await first.preview("deleted")).statusCode, 400);
  assert.deepEqual(first.calls, [{ url: `${apiBase}/invites/deleted?with_counts=true`, authorization: "Bot example" }]);
  const cached = storage.state.cache.get("deleted");
  assert.deepEqual(cached.payload, { notFound: true });
  assert.equal(+cached.expires_at, startedAt + 60_000);

  const replica = fixture(storage);
  await assert.rejects(replica.resolve("deleted", { allowWebFallback: true }), { statusCode: 400, code: "discord_invite_not_found" });
  assert.deepEqual(replica.calls, []);
});

test("an unclassified anonymous 404 leaves the invite eligible for another lookup", async () => {
  const storage = fakeStorage();
  const f = fixture(storage, { responses: [reply(404, {}), reply(200, { guild })] });
  await assert.rejects(f.resolve("available"), { statusCode: 502, code: "discord_invite_lookup_unavailable" });
  assert.equal(storage.state.cache.has("available"), false);
  assert.equal((await f.resolve("available")).guildId, guild.id);
  assert.equal(f.calls.length, 2);
});

test("a bot cooldown stays with its authorization and does not fall back to the public route", async () => {
  const storage = fakeStorage();
  const f = fixture(storage, { botToken: "example", responses: [reply(429, {}, { "Retry-After": "29.25" }), reply(200, { guild })] });
  const blocked = await f.preview("limited");
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.headers["Retry-After"], "30");
  assert.equal(f.calls.length, 1);
  assert.equal(storage.state.cooldownWrites, 0);

  assert.equal((await f.resolve("anonymous")).guildId, guild.id);
  assert.deepEqual(f.calls.map(call => call.authorization), ["Bot example", null]);
});

test("preview, conversion and guild checks use the selected bot and keep its invite cooldown", async () => {
  const verifierToken = "selected-bot";
  const f = fixture(fakeStorage(), { botToken: "default-bot", verifierToken, responses: [
    reply(200, { guild }),
    reply(200, { guild }),
    reply(200, { guild }),
    reply(200, { ...guild, features: [] }),
    reply(200, guild),
    reply(429, {}, { "Retry-After": "45" })
  ] });

  assert.equal((await f.preview("selected-preview")).statusCode, 200);
  assert.equal((await f.preview("selected-fresh", true)).statusCode, 200);
  const converted = await f.preview("selected-conversion", true, "create_invite", true);
  assert.equal(converted.statusCode, 200);
  assert.deepEqual({ ...converted.body.guildChecks }, { ageRestricted: false, joinApplicationEnabled: false });
  assert.equal((await f.preview(guild.id, true)).statusCode, 200);
  for (const code of ["selected-limited", "selected-still-limited"]) {
    const limited = await f.preview(code, true);
    assert.equal(limited.statusCode, 429);
    assert.equal(limited.headers["Retry-After"], "45");
  }

  assert.deepEqual(f.calls.map(call => call.url), [
    `${apiBase}/invites/selected-preview?with_counts=true`,
    `${apiBase}/invites/selected-fresh?with_counts=true`,
    `${apiBase}/invites/selected-conversion?with_counts=true`,
    `${apiBase}/guilds/${guild.id}`,
    `${apiBase}/guilds/${guild.id}`,
    `${apiBase}/invites/selected-limited?with_counts=true`
  ]);
  assert.ok(f.calls.every(call => call.authorization === `Bot ${verifierToken}`));
});

test("a fresh preview and age check can reuse the same just-read Discord invite", async () => {
  for (const botToken of ["example", ""]) {
    const storage = fakeStorage();
    const f = fixture(storage, { botToken, responses: [reply(200, { guild }), reply(200, { guild: { ...guild, nsfw_level: 3 } })] });
    assert.equal((await f.preview("age-check", true)).body.ageRestricted, false);
    assert.equal((await f.checkAge("age-check")).ageRestricted, false);
    assert.equal(f.calls.length, 1);

    storage.state.now += 1_000;
    assert.equal((await f.preview("age-check", true)).body.ageRestricted, true);
    assert.deepEqual(f.calls, Array.from({ length: 2 }, () => ({
      url: `${apiBase}/invites/age-check?with_counts=true`, authorization: botToken ? `Bot ${botToken}` : null
    })));
  }
});

test("a fresh preview reuses authoritative anonymous age data after a bot lookup fails", async () => {
  const f = fixture(fakeStorage(), { botToken: "example", responses: [reply(403, {}), reply(200, { guild })] });
  const preview = await f.preview("age-check", true);
  assert.equal(preview.statusCode, 200);
  assert.equal(preview.body.ageRestricted, false);
  assert.deepEqual(f.calls, [
    { url: `${apiBase}/invites/age-check?with_counts=true`, authorization: "Bot example" },
    { url: `${apiBase}/invites/age-check?with_counts=true`, authorization: null }
  ]);
});

test("a fresh anonymous invite without age data checks the resolved guild", async () => {
  const f = fixture(fakeStorage(), { botToken: "example", responses: [
    reply(403, {}), reply(200, { guild: { id: guild.id, name: guild.name } }), reply(200, { ...guild, nsfw_level: 3 })
  ] });
  const preview = await f.preview("age-check", true);
  assert.equal(preview.statusCode, 200);
  assert.equal(preview.body.ageRestricted, true);
  assert.deepEqual(f.calls, [
    { url: `${apiBase}/invites/age-check?with_counts=true`, authorization: "Bot example" },
    { url: `${apiBase}/invites/age-check?with_counts=true`, authorization: null },
    { url: `${apiBase}/guilds/${guild.id}`, authorization: "Bot example" }
  ]);
});

test("a fresh anonymous preview honors a rate limit even with a recent display result", async () => {
  const storage = fakeStorage();
  const f = fixture(storage, { responses: [reply(200, { guild }), reply(429, {}, { "Retry-After": "300" })] });
  assert.equal((await f.preview("age-check")).statusCode, 200);
  storage.state.now += 1_000;
  const blocked = await f.preview("age-check", true);
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.headers["Retry-After"], "300");
  assert.equal(f.calls.length, 2);
});

test("Create Invite can reuse a recently verified guild while unknown or stale invites still follow the Discord cooldown", async () => {
  const storage = fakeStorage();
  const f = fixture(storage, { botToken: "example", responses: [
    reply(200, { guild }),
    reply(429, {}, { "Retry-After": "3600" }),
    reply(200, { ...guild, nsfw_level: 3 })
  ] });
  assert.equal((await f.preview("verified")).body.guildId, guild.id);
  storage.state.now += 2_000;
  assert.equal((await f.preview("limited", true, "create_invite")).statusCode, 429);

  const verified = await f.preview("verified", true, "create_invite");
  assert.equal(verified.statusCode, 200);
  assert.equal(verified.body.guildId, guild.id);
  assert.equal(verified.body.ageRestricted, true);
  assert.equal(Object.hasOwn(verified.body, "guildChecks"), false);
  assert.deepEqual(f.calls.map(call => call.url), [
    `${apiBase}/invites/verified?with_counts=true`,
    `${apiBase}/invites/limited?with_counts=true`,
    `${apiBase}/guilds/${guild.id}`
  ]);
  assert.equal((await f.preview("verified", true, "directly")).statusCode, 429);

  const cached = storage.state.cache.get("verified");
  storage.state.cache.set("display-only", { ...cached, payload: { guildId: guild.id } });
  storage.state.cache.set("missing", { ...cached, payload: { notFound: true } });
  assert.equal((await f.preview("display-only", true, "create_invite")).statusCode, 429);
  assert.equal((await f.preview("missing", true, "create_invite")).statusCode, 400);
  storage.state.now = +cached.expires_at;
  assert.equal((await f.preview("verified", true, "create_invite")).statusCode, 429);
  assert.equal(f.calls.length, 3);
});

test("Create Invite reuses a verification saved by another replica while waiting for the lock", async () => {
  const storage = fakeStorage();
  const first = fixture(storage, { botToken: "example", responses: [reply(200, { guild })] });
  const second = fixture(storage, { botToken: "example", responses: [reply(200, { ...guild, guild }), reply(200, guild)] });
  storage.state.beforeInviteLock = async () => {
    assert.equal((await first.preview("shared-invite")).body.guildId, guild.id);
  };

  const result = await second.preview("shared-invite", true, "create_invite");
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.guildId, guild.id);
  assert.deepEqual(first.calls.map(call => call.url), [`${apiBase}/invites/shared-invite?with_counts=true`]);
  assert.deepEqual(second.calls.map(call => call.url), [`${apiBase}/guilds/${guild.id}`]);
});

test("conversion checks use one matching guild read for age and join applications during invite cooldown", async () => {
  const storage = fakeStorage();
  const applications = ["MEMBER_VERIFICATION_GATE_ENABLED", "MEMBER_VERIFICATION_MANUAL_APPROVAL"];
  const f = fixture(storage, { botToken: "example", responses: [
    reply(200, { guild }),
    reply(429, {}, { "Retry-After": "3600" }),
    reply(200, { ...guild, nsfw_level: 3, features: applications }),
    reply(200, { ...guild, features: ["MEMBER_VERIFICATION_GATE_ENABLED"] }),
    reply(200, { id: guild.id, features: applications }),
    reply(200, { ...guild, features: [null] }),
    reply(200, { ...guild, id: "222222222222222222", features: applications }),
    reply(403, { message: "Missing access" })
  ] });
  assert.equal((await f.preview("verified")).body.guildId, guild.id);
  assert.equal((await f.preview("limited", true, "create_invite", true)).statusCode, 429);

  const expected = [
    { ageRestricted: true, joinApplicationEnabled: true },
    { ageRestricted: false, joinApplicationEnabled: false },
    { ageRestricted: null, joinApplicationEnabled: true },
    { ageRestricted: false, joinApplicationEnabled: null },
    { ageRestricted: null, joinApplicationEnabled: null },
    { ageRestricted: null, joinApplicationEnabled: null }
  ];
  for (const checks of expected) {
    const callsBefore = f.calls.length;
    const result = await f.preview("verified", true, "create_invite", true);
    assert.equal(result.statusCode, 200);
    assert.equal(result.body.guildId, guild.id);
    assert.deepEqual({ ...result.body.guildChecks }, checks);
    assert.deepEqual(f.calls.slice(callsBefore), [{ url: `${apiBase}/guilds/${guild.id}`, authorization: "Bot example" }]);
  }
});

test("a fresh 10006 replaces the positive cache even when another method checked the invite", async () => {
  const storage = fakeStorage();
  const f = fixture(storage, { botToken: "example", responses: [
    reply(200, { guild }),
    reply(404, { code: 10006 })
  ] });
  assert.equal((await f.preview("revoked")).statusCode, 200);
  storage.state.now += 1_000;
  assert.equal((await f.preview("revoked", true, "directly")).statusCode, 400);
  assert.equal((await f.preview("revoked", true, "create_invite")).statusCode, 400);
  assert.equal(f.calls.length, 2);
});

test("replacement verification reads Discord even if a fresh display cache exists", async () => {
  const storage = fakeStorage();
  const cachedGuild = { guildId: guild.id, guildName: guild.name };
  storage.state.cache.set("replacement", { payload: cachedGuild, expires_at: new Date(startedAt + 60_000), stale_until: new Date(startedAt + 120_000) });
  const f = fixture(storage, { responses: [reply(404, { code: 10006 })] });
  assert.equal((await f.resolve("replacement")).guildId, guild.id);
  assert.deepEqual(f.calls, []);
  await assert.rejects(f.resolve("replacement", { requireCurrent: true, allowWebFallback: true }), { statusCode: 400, code: "discord_invite_not_found" });
  assert.deepEqual(f.calls, [{ url: `${apiBase}/invites/replacement?with_counts=true`, authorization: null }]);
});
