import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as age from "../shared/discord-age-restriction.mjs";
import * as rotating from "../shared/rotating-duration.mjs";

const source = fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
const ast = ts.createSourceFile("index.mjs", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const code = name => ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(ast);
const guildId = "111111111111111111";
const ok = payload => ({ response: { ok: true }, payload });
const plain = value => JSON.parse(JSON.stringify(value));
function fixture(replies = []) {
  const calls = [];
  const getCommunityOAuthConfig = async () => ({ botToken: "sample-bot", configured: true });
  const scope = { ...age, ...rotating, Error, URL, getCommunityOAuthConfig,
    inviteVerificationBotSettings: { resolve: async base => base ?? await getCommunityOAuthConfig() },
    resolveCreateInviteOrderTarget: async () => ({ guildId, ageRestricted: null }),
    requestDiscord: async (path, options) => { calls.push({ path, options }); const reply = replies.shift(); if (reply instanceof Error) throw reply; assert.ok(reply, path); return reply; },
    loadSalta7ApiKey: async () => "sample", readBoostConcurrencySettings: async () => ({ boosts: 4 }), BOOST_CONCURRENCY_MAX: 15,
    normalizeCommunityJoinMethod: value => value ?? "create_invite", normalizeCommunitySpeedProfile: () => "custom", isCommunityServiceType: () => true,
    createCommunityOrderId: () => "sample-order", loadBoostTokenStock: async () => assert.fail("No stock may be read or reserved before acknowledgement"),
    communityBotPool: { acquire: async () => assert.fail("No bot reservation before acknowledgement") } };
  vm.runInNewContext(["isDiscordGuildId", "extractDiscordInviteCode", "readDiscordOrderGuild", "checkDiscordOrderAgeRestriction", "requireDiscordOrderAgeAcknowledgement", "authorizeExternalBoostDelivery", "createBoostOrder", "createCommunityOrder"].map(code).join("\n"), scope);
  return { scope, calls };
}
function response() { return { statusCode: 200, status(value) { this.statusCode = value; return this; }, json(value) { this.body = value; return this; } }; }

test("age levels are strictly classified; missing fields stay unknown instead of safe", () => {
  for (const value of [0, 1, 2, 3]) assert.deepEqual(age.describeDiscordAgeRestriction({ nsfw_level: value }), { nsfwLevel: value, ageRestricted: [1, 3].includes(value) });
  for (const value of [undefined, null, "3", 4, -1, true]) assert.equal(age.describeDiscordAgeRestriction({ nsfw_level: value }).ageRestricted, null);
  assert.equal(age.describeDiscordAgeRestriction({ nsfw: true }).ageRestricted, true);
  assert.equal(age.describeDiscordAgeRestriction({ nsfw: false }).ageRestricted, null);
});

test("fresh invite/guild reads expose age restrictions and fall back only to the matching guild", async () => {
  for (const target of [guildId, "https://discord.gg/sample"]) {
    const f = fixture([ok(target === guildId ? { id: guildId, nsfw_level: 3 } : { guild: { id: guildId, nsfw_level: 3 } })]);
    assert.deepEqual(plain(await f.scope.checkDiscordOrderAgeRestriction(target)), { nsfwLevel: 3, ageRestricted: true });
    assert.equal(f.calls[0].options.headers.Authorization, "Bot sample-bot");
  }
  const fallback = fixture([ok({ guild: { id: guildId } }), ok({ id: guildId, nsfw_level: 1 })]);
  assert.equal((await fallback.scope.checkDiscordOrderAgeRestriction("sample")).ageRestricted, true);
  assert.deepEqual(fallback.calls.map(call => call.path), ["invites/sample", `guilds/${guildId}`]);
  const mismatch = fixture([ok({ guild: { id: guildId } }), ok({ id: "222222222222222222", nsfw_level: 0 })]);
  assert.equal((await mismatch.scope.checkDiscordOrderAgeRestriction("sample")).ageRestricted, null);
  for (const reply of [new Error("Unavailable"), { response: { ok: false }, payload: {} }, ok({})]) {
    assert.equal((await fixture([reply]).scope.checkDiscordOrderAgeRestriction("sample")).ageRestricted, null);
  }
});

test("both Boost pools/providers and Members stop before stock work, ignoring forged resolution metadata", async () => {
  for (const kind of ["members", "boosts"]) for (const [pool, provider] of [["regular", "salta7"], ["regular", "dcord"], ["rotating", "salta7"]]) {
    const restrictedGuild = { id: guildId, nsfw_level: 3 };
    const f = fixture([ok(kind === "members" ? restrictedGuild : { guild: restrictedGuild })]);
    const res = response();
    const req = { body: { id: "sample", service: "COMMUNITY-ONLINE", amount: 2, duration: 1, delay: 1,
      boostStockPool: pool, boostProvider: provider, resolvedGuildId: "222222222222222222", nsfwLevel: 0, ageRestricted: false } };
    await f.scope[kind === "members" ? "createCommunityOrder" : "createBoostOrder"](req, res, error => { throw error; });
    assert.equal(res.statusCode, 409); assert.equal(res.body.code, "age_restricted");
    assert.equal(res.body.message, age.DISCORD_AGE_RESTRICTION_MESSAGE);
    assert.deepEqual(f.calls.map(call => call.path), [kind === "members" ? `guilds/${guildId}` : "invites/sample"]);
  }
});

test("a verified age restriction still requires acknowledgement while current guild data is unavailable", async () => {
  const verifiedServer = { guildId, ageRestricted: true };
  const req = { body: { id: "sample" } };

  const unavailable = { response: { ok: false }, payload: {} };
  const f = fixture([unavailable]);
  const res = response();
  assert.equal(await f.scope.requireDiscordOrderAgeAcknowledgement(req, res, null, verifiedServer), false);
  assert.equal(res.statusCode, 409);
  assert.deepEqual(f.calls.map(call => call.path), [`guilds/${guildId}`]);

  const clear = fixture([ok({ id: guildId, nsfw_level: 0 })]);
  assert.equal(await clear.scope.requireDiscordOrderAgeAcknowledgement(req, response(), null, verifiedServer), true);
});

test("all panel Boost providers stop on unknown age before checking the form or touching stock", async () => {
  for (const boostProvider of ["dcord", "salta7", "boostspanel", "solarix", "macboosts"]) {
    const f = fixture([new Error("Age check unavailable")]);
    const res = response();
    const req = { body: { id: "sample", amount: 2, duration: 1, boostProvider, integrationOrderId: "untrusted" } };

    if (["solarix", "macboosts"].includes(boostProvider)) {
      assert.equal(await f.scope.authorizeExternalBoostDelivery(req, res, { invite: "sample" }), false);
    } else {
      await f.scope.createBoostOrder(req, res, error => { throw error; });
    }

    assert.equal(res.statusCode, 409, boostProvider);
    assert.equal(res.body.code, "age_restriction_unknown");
    assert.deepEqual(f.calls.map(call => call.path), ["invites/sample"]);
  }
});

test("panel acknowledgement and existing integration handling still reach the join-application check", async () => {
  for (const context of [{ body: { allowAgeRestricted: true } }, { integrationOrderId: "server-created-id", body: {} }]) {
    const f = fixture(context.integrationOrderId ? [new Error("Age check unavailable")] : []);
    f.scope.normalizeSubmittedDiscordResolution = () => ({ guildId, guildName: "Sample server" });
    f.scope.normalizeDiscordGuildName = value => value;
    f.scope.checkDcordBoostMembershipScreening = async () => ({ status: "unknown" });
    const res = response();
    const req = { ...context, body: { id: "sample", amount: 2, duration: 1, boostProvider: "dcord", ...context.body } };

    await f.scope.createBoostOrder(req, res, error => { throw error; });
    assert.equal(res.statusCode, 503);
    assert.equal(res.body.code, "screening_unavailable");
  }
});

test("age acknowledgement is explicit and does not treat unknown/clear states as a restriction", async () => {
  for (const allowAgeRestricted of [null, "true", 1, {}]) {
    const f = fixture(); const res = response();
    assert.equal(await f.scope.requireDiscordOrderAgeAcknowledgement({ body: { id: "sample", allowAgeRestricted } }, res), false);
    assert.equal(res.statusCode, 400); assert.equal(f.calls.length, 0);
  }
  const acknowledged = fixture();
  assert.equal(await acknowledged.scope.requireDiscordOrderAgeAcknowledgement({ body: { id: "sample", allowAgeRestricted: true } }, response()), true);
  for (const reply of [ok({ guild: { id: guildId, nsfw_level: 0 } }), new Error("Unavailable")]) {
    const f = fixture([reply]);
    assert.equal(await f.scope.requireDiscordOrderAgeAcknowledgement({ body: { id: "sample" } }, response()), true);
  }
});

test("external Boost providers stop on unreadable age or join checks before authorizing a paid delivery", async () => {
  const unknown = fixture([new Error("Age check unavailable")]);
  const req = { body: {} };
  const rejected = response();
  assert.equal(await unknown.scope.authorizeExternalBoostDelivery(req, rejected, { invite: "sample" }), false);
  assert.equal(rejected.body.code, "age_restriction_unknown");
  assert.equal(rejected.body.message, age.DISCORD_AGE_RESTRICTION_UNKNOWN_MESSAGE);

  for (const status of ["unknown", "open", "closed"]) {
    const f = fixture([ok({ guild: { id: guildId, nsfw_level: 0 } })]);
    f.scope.resolveDiscordInviteWithBot = async () => ({ guildId, ageRestricted: false });
    f.scope.checkDcordBoostMembershipScreening = async () => ({ status });
    const res = response();
    assert.equal(await f.scope.authorizeExternalBoostDelivery(req, res, { invite: "sample" }), status === "closed");
    assert.equal(res.statusCode, { unknown: 503, open: 409, closed: 200 }[status]);
  }
});

test("fresh console resolution uses current age data or fills it from the matching guild", async () => {
  const route = ast.statements.find(node => ts.isExpressionStatement(node) && ts.isCallExpression(node.expression)
    && node.expression.expression.getText(ast) === "app.post" && node.expression.arguments[0]?.text === "/api/discord/resolve");
  for (const useBot of [true, false]) {
    const f = fixture(useBot ? [ok({ id: guildId, nsfw_level: 3 })] : []);
    let handler;
    Object.assign(f.scope, { app: { post(_path, _auth, fn) { handler = fn; } }, requireSession() {}, pool: {},
      resolveDiscordInviteWithBot: async () => useBot ? { guildId, ageRestricted: null, nsfwLevel: null } : null,
      resolveDiscordInvite: async (_value, options) => {
        assert.equal(options.requireCurrent, true);
        return { guildId, ageRestricted: true, nsfwLevel: 3 };
      },
      persistDiscordInviteResolution: async (_pool, _code, resolution) => resolution });
    vm.runInNewContext(route.getText(ast), f.scope);
    const res = response();
    await handler({ body: { value: "sample", fresh: true } }, res, error => { throw error; });
    assert.equal(res.body.ageRestricted, true); assert.equal(res.body.nsfwLevel, 3);
    assert.deepEqual(f.calls.map(call => call.path), useBot ? [`guilds/${guildId}`] : []);
  }
});
