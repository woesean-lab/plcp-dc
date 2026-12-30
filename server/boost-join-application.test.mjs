import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as rotatingDuration from "../shared/rotating-duration.mjs";

const source = fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
const ast = ts.createSourceFile("index.mjs", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const fn = name => ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(ast);
const bypassFlag = ast.statements.find(node => ts.isVariableStatement(node)
  && node.declarationList.declarations.some(declaration => declaration.name.getText(ast) === "DISCORD_INVITE_FLAG_APPLICATION_BYPASS")).getText(ast);
const guildId = "123456789012345678";
const applicationFeatures = ["MEMBER_VERIFICATION_GATE_ENABLED", "MEMBER_VERIFICATION_MANUAL_APPROVAL"];
const serverInfo = { guildId, guildName: "Example server", bypassesJoinApplication: false };
const ok = payload => ({ response: { ok: true, status: 200 }, payload });
const failure = status => ({ response: { ok: false, status }, payload: {} });
const invite = (flags = 0, features = applicationFeatures) => ok({ flags, guild: { id: guildId, features } });
const plain = value => JSON.parse(JSON.stringify(value));

function fixture(replies = [invite()], { botToken = "test-bot", info = serverInfo, verifierToken, ageRestricted = false } = {}) {
  const calls = [], saved = [], delivered = [], inviteLookups = [], ageChecks = [];
  let stockReads = 0, stockWrites = 0;
  const stock = { oneMonth: ["stock-token"], threeMonth: [] };
  const scope = {
    requireDiscordOrderAgeAcknowledgement: async (_req, _res, config) => { ageChecks.push(config.botToken); return true; },
    checkDiscordOrderAgeRestriction: async (_invite, config) => { ageChecks.push(config.botToken); return { ageRestricted }; },
    DISCORD_AGE_RESTRICTION_MESSAGE: "The Discord server is age restricted.",
    DISCORD_AGE_RESTRICTION_UNKNOWN_MESSAGE: "The Discord server age could not be verified.",
    ...rotatingDuration,
    URL,
    getCommunityOAuthConfig: async () => ({ botToken }),
    inviteVerificationBotSettings: { resolve: async (base = { botToken }) => verifierToken ? { ...base, botToken: verifierToken } : base },
    requestDiscord: async (path, options) => {
      calls.push({ path, options });
      const reply = replies[calls.length - 1];
      if (reply instanceof Error) throw reply;
      assert.ok(reply, `Unexpected Discord request: ${path}`);
      return reply;
    },
    resolveDiscordInviteWithBot: async (_invite, token) => { inviteLookups.push(token); return info; },
    resolveDiscordInvite: async () => assert.fail("Unexpected cached invite fallback"),
    normalizeDiscordGuildName: value => value,
    loadSalta7ApiKey: async () => "test-key",
    readBoostConcurrencySettings: async () => ({ boosts: 4 }),
    BOOST_CONCURRENCY_MAX: 15,
    loadBoostTokenStock: async () => { stockReads++; return stock; },
    saveBoostTokenStock: async value => { stockWrites++; return value; },
    reserveDcordProxies: async () => ["test-proxy"],
    rotatingBoostStock: { reserveForDelivery: async () => assert.fail("Unexpected rotating stock reservation") },
    createDcordOrderId: () => "test-order",
    redactToken: () => "masked",
    saveDcordOrderTokens: async () => {},
    saveDcordOrderProxies: async () => {},
    saveTrackedOrderPayload: async order => saved.push(plain(order)),
    processDcordBoostOrder: async order => delivered.push(plain(order)),
    summarizeBoostTokenStock: value => value,
    console
  };
  vm.runInNewContext(bypassFlag + "\n" + [
    "isDiscordGuildId", "extractDiscordInviteCode", "normalizeSubmittedDiscordResolution",
    "hasCommunityApplyToJoin", "checkDcordBoostMembershipScreening", "createQueuedDcordResult",
    "createBoostOrder", "validateEldoradoIntegrationInvite"
  ].map(fn).join("\n"), scope);
  return {
    calls, saved, delivered, inviteLookups, ageChecks,
    get stockReads() { return stockReads; },
    get stockWrites() { return stockWrites; },
    check: async (overrides = {}, value = "customer") => plain(await scope.checkDcordBoostMembershipScreening(value, { ...info, ...overrides })),
    validate: (overrides = {}) => scope.validateEldoradoIntegrationInvite({ kind: "boosts", invite: "https://discord.gg/customer", ...overrides }),
    create: async (body = {}) => {
      const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(value) { this.body = plain(value); return this; } };
      await scope.createBoostOrder({ body: { id: "https://discord.gg/customer", amount: 2, duration: 1,
        resolvedGuildId: guildId, resolvedGuildName: "Example server", ...body } }, res, error => { throw error; });
      return res;
    }
  };
}

test("post-join rules and onboarding do not require a join application", async () => {
  for (const features of [[], ["MEMBER_VERIFICATION_GATE_ENABLED"], ["GUILD_ONBOARDING", "MEMBER_VERIFICATION_GATE_ENABLED"]]) {
    const api = fixture([invite(0, features)]);
    assert.deepEqual(await api.check(), { status: "closed", enabled: false });
    assert.deepEqual(api.calls.map(call => call.path), ["invites/customer"]);
  }
});

test("a fresh bypass invite overrides stale negative metadata without reading any verification form", async () => {
  const api = fixture([invite(8)]);
  assert.deepEqual(await api.check({}, "https://discord.gg/customer"), { status: "closed", enabled: false, bypassedByInvite: true });
  assert.equal(api.calls.length, 1);
  assert.equal(api.calls[0].path, "invites/customer");
  assert.equal(api.calls[0].options.headers.Authorization, "Bot test-bot");
});

test("a confirmed application without bypass warns, even when submitted metadata claims bypass", async () => {
  const api = fixture([invite(0), invite(1)]);
  assert.deepEqual(await api.check({ bypassesJoinApplication: true }), { status: "open", enabled: true });
  // An unrelated invite flag must not grant an application bypass.
  assert.deepEqual(await api.check(), { status: "open", enabled: true });
});

test("each check refreshes flags when a customer's invite settings change in either direction", async () => {
  const api = fixture([invite(0), invite(8), invite(0)]);
  assert.equal((await api.check()).status, "open");
  assert.equal((await api.check()).bypassedByInvite, true);
  assert.equal((await api.check({ bypassesJoinApplication: true })).status, "open");
  assert.deepEqual(api.calls.map(call => call.path), ["invites/customer", "invites/customer", "invites/customer"]);
});

test("missing invite features fall back to the guild access settings, not form fields", async () => {
  for (const features of [applicationFeatures, ["MEMBER_VERIFICATION_GATE_ENABLED"]]) {
    const api = fixture([invite(0, null), ok({ id: guildId, features })]);
    assert.equal((await api.check()).status, features === applicationFeatures ? "open" : "closed");
    assert.deepEqual(api.calls.map(call => call.path), ["invites/customer", `guilds/${guildId}`]);
  }
});

test("an unreadable or mismatched fresh invite remains unknown rather than using cached bypass", async () => {
  for (const reply of [failure(403), failure(404), failure(429), new Error("Discord unavailable"), ok({ flags: 8, guild: { id: "987654321098765432" } }), ok({})]) {
    const api = fixture([reply]);
    assert.deepEqual(await api.check({ bypassesJoinApplication: true }), { status: "unknown", enabled: false });
    assert.equal(api.calls.length, 1);
  }
});

test("unreadable or incomplete guild access settings cannot confirm an open application", async () => {
  for (const reply of [failure(403), failure(404), failure(429), new Error("Discord unavailable"), ok({ id: guildId }), ok({ id: "987654321098765432", features: applicationFeatures })]) {
    const api = fixture([invite(0, null), reply]);
    assert.deepEqual(await api.check(), { status: "unknown", enabled: false });
    assert.equal(api.calls.length, 2);
  }
});

test("an open application still warns when invite bypass flags are missing or malformed", async () => {
  for (const flags of [undefined, null, "8", -1, 1.5]) {
    const reply = invite();
    reply.payload.flags = flags;
    assert.deepEqual(await fixture([reply]).check(), { status: "open", enabled: true });
  }
  const absentFlags = ok({ guild: { id: guildId, features: applicationFeatures } });
  assert.deepEqual(await fixture([absentFlags]).check(), { status: "open", enabled: true });
  const rulesOnly = ok({ guild: { id: guildId, features: ["MEMBER_VERIFICATION_GATE_ENABLED"] } });
  assert.deepEqual(await fixture([rulesOnly]).check(), { status: "closed", enabled: false });
});

test("public invite checks work without a bot, including confirmed bypass and rules-only servers", async () => {
  for (const [reply, status] of [[invite(0), "open"], [invite(8), "closed"], [invite(0, ["MEMBER_VERIFICATION_GATE_ENABLED"]), "closed"]]) {
    const api = fixture([reply], { botToken: "" });
    assert.equal((await api.check()).status, status);
    assert.deepEqual(api.calls.map(call => call.path), ["invites/customer"]);
    assert.deepEqual(Object.keys(api.calls[0].options.headers), []);
  }
  const incomplete = fixture([invite(0, null)], { botToken: "" });
  assert.equal((await incomplete.check()).status, "unknown");
  assert.equal(incomplete.calls.length, 1);
});

test("invalid input does not trigger Discord requests", async () => {
  const invalid = fixture([]);
  assert.equal((await invalid.check({ guildId: "invalid" })).status, "unknown");
  assert.equal((await invalid.check({}, "https://example.com/invite")).status, "unknown");
  assert.equal(invalid.calls.length, 0);
});

test("both Boost providers start orders for rules-only servers and fresh bypass invites", async () => {
  for (const boostProvider of ["salta7", "dcord"]) for (const reply of [invite(0, ["MEMBER_VERIFICATION_GATE_ENABLED"]), invite(8)]) {
    const api = fixture([reply]);
    const result = await api.create({ boostProvider, resolvedBypassesJoinApplication: false });
    assert.equal(result.statusCode, 200);
    assert.equal(api.saved.length, 1);
    assert.equal(api.delivered.length, 1);
    assert.equal(api.stockWrites, 1);
  }
});

test("confirmed applications warn before consuming stock; the existing explicit override still works", async () => {
  for (const boostProvider of ["salta7", "dcord"]) {
    const api = fixture([invite(0), invite(0)]);
    const blocked = await api.create({ boostProvider, resolvedBypassesJoinApplication: true });
    assert.equal(blocked.statusCode, 409);
    assert.match(blocked.body.message, /Disable the join form/);
    assert.equal(api.stockReads, 0);
    assert.equal(api.stockWrites, 0);
    assert.equal(api.saved.length, 0);
    assert.equal(api.delivered.length, 0);
    assert.equal((await api.create({ boostProvider, allowMembershipScreening: true })).statusCode, 200);
    assert.equal(api.saved.length, 1);
  }
});

test("unverified screening stops both providers before consuming stock, even with an explicit override", async () => {
  for (const boostProvider of ["salta7", "dcord"]) for (const allowMembershipScreening of [false, true]) {
    for (const reply of [failure(403), failure(404), failure(429), new Error("Discord unavailable"), ok({})]) {
      const api = fixture([reply]);
      const result = await api.create({ boostProvider, allowMembershipScreening });
      assert.equal(result.statusCode, 503);
      assert.equal(result.body.code, "screening_unavailable");
      assert.equal(api.stockReads, 0);
      assert.equal(api.stockWrites, 0);
      assert.equal(api.saved.length, 0);
      assert.equal(api.delivered.length, 0);
    }
  }
});

test("missing bypass flags show the existing application warning before regular or rotating stock is reserved", async () => {
  for (const body of [{ boostProvider: "salta7" }, { boostProvider: "dcord" }, { boostProvider: "salta7", boostStockPool: "rotating" }]) {
    const api = fixture([ok({ guild: { id: guildId, features: applicationFeatures } })]);
    assert.equal((await api.create(body)).statusCode, 409);
    assert.equal(api.stockReads, 0);
    assert.equal(api.stockWrites, 0);
    assert.equal(api.saved.length, 0);
    assert.equal(api.delivered.length, 0);
  }
  const api = fixture([failure(403)]);
  assert.equal((await api.create({ boostStockPool: "rotating" })).statusCode, 503);
  assert.equal(api.stockReads, 0);
  assert.equal(api.saved.length, 0);
});

test("Eldorado uses the same distinction and bypass refresh as regular Boost orders", async () => {
  for (const reply of [invite(0, ["MEMBER_VERIFICATION_GATE_ENABLED"]), invite(8)]) {
    assert.equal((await fixture([reply]).validate()).screening, "closed");
  }
  await assert.rejects(fixture([invite(0)]).validate(), error => error.code === "join_application" && error.statusCode === 409);
  await assert.rejects(fixture([ok({ guild: { id: guildId, features: applicationFeatures } })]).validate(), error => error.code === "join_application" && error.statusCode === 409);
  await assert.rejects(fixture([failure(403)]).validate(), error => error.code === "screening_unavailable" && error.statusCode === 503);
});

test("the SolarixAIO integration checks age restrictions and then applies normal join-application checks", async () => {
  for (const options of [{ ageRestricted: true }, { ageRestricted: null, info: { ...serverInfo, ageRestricted: true } }]) {
    const api = fixture([], { ...options, verifierToken: "integration-verifier" });
    await assert.rejects(api.validate({ checkAgeRestriction: true, allowAgeRestricted: true }), { code: "age_restricted", statusCode: 409 });
    assert.deepEqual(api.ageChecks, ["integration-verifier"]);
    assert.equal(api.calls.length, 0);
  }
  const unknown = fixture([], { ageRestricted: null });
  await assert.rejects(unknown.validate({ checkAgeRestriction: true }), { code: "age_restriction_unknown", statusCode: 409 });
  assert.equal(unknown.calls.length, 0);
  const open = fixture([invite(), invite(1)], { ageRestricted: false });
  await assert.rejects(open.validate({ checkAgeRestriction: true }), { code: "join_application" });
  assert.equal((await fixture([invite(8)]).validate({ checkAgeRestriction: true })).screening, "closed");
});

test("Boost and Eldorado use the selected verifier for resolution and fresh invite screening", async () => {
  const verifierToken = "selected-verifier";
  const api = fixture([invite(8), invite(8)], { verifierToken });

  assert.equal((await api.create({ boostProvider: "salta7", resolvedGuildId: undefined })).statusCode, 200);
  assert.equal((await api.validate()).screening, "closed");

  assert.deepEqual(api.ageChecks, [verifierToken]);
  assert.deepEqual(api.inviteLookups, [verifierToken, verifierToken]);
  assert.deepEqual(api.calls.map(call => call.options.headers.Authorization), [`Bot ${verifierToken}`, `Bot ${verifierToken}`]);
  assert.equal(api.saved[0].serverInvite, "https://discord.gg/customer");
});
