import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { captureCommunityInviteRestriction, getCommunityInviteRestrictionCopy, isDiscordGuildInviteLimited } from "../shared/community-invite-restriction.mjs";

const now = Date.parse("2026-11-25T12:00:00Z");
const source = fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
const ast = ts.createSourceFile("index.mjs", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const fn = name => ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
const response = { response: { status: 400 }, payload: { code: 400002, message: "private raw response", access_token: "secret" }, diagnosticSecrets: ["secret"] };
const pausedInvitesResponse = { response: { status: 403 }, payload: { code: 40069, message: "Invites are currently paused for this server. Please try again later." } };

test("restriction snapshots distinguish a live join rejection from guild settings without copying sensitive fields", () => {
  const snapshot = captureCommunityInviteRestriction({ result: response, added: 464, delay: 20, speedProfile: "custom" }, now);
  assert.deepEqual(snapshot, { source: "join_response", detectedAt: "2026-11-25T12:00:00.000Z", discordCode: 400002, httpStatus: 400, added: 464, configuredDelay: 20, speedProfile: "custom" });
  assert.equal(JSON.stringify(snapshot).includes("secret"), false);
  assert.equal(JSON.stringify(snapshot).includes("private raw"), false);
  const restriction = getCommunityInviteRestrictionCopy(snapshot);
  assert.equal(restriction.title, "New member access restricted");
  assert.equal(restriction.details, "Discord rejected a member join · Discord 400002 · HTTP 400");
  assert.equal(restriction.action, "Recheck member access");
  const settings = captureCommunityInviteRestriction({ guild: { features: ["INVITES_DISABLED"], incidents_data: { invites_disabled_until: "2026-11-25T13:00:00Z" } } }, now);
  assert.equal(settings.source, "guild_settings"); assert.equal(settings.invitesDisabled, true);
  assert.equal(settings.invitesDisabledUntil, "2026-11-25T13:00:00.000Z");
  assert.equal(getCommunityInviteRestrictionCopy(settings).title, "Server invite links disabled");
});

test("expired pause timestamps are omitted and unknown historical reasons are not invented", () => {
  const settings = captureCommunityInviteRestriction({ guild: { features: [], incidents_data: { invites_disabled_until: "2026-11-25T11:00:00Z" } } }, now);
  assert.equal(settings.invitesDisabledUntil, undefined);
  assert.equal(getCommunityInviteRestrictionCopy(settings).title, "Server access needs review");
  assert.equal(getCommunityInviteRestrictionCopy().title, "Server access needs review");
  assert.equal(getCommunityInviteRestrictionCopy(captureCommunityInviteRestriction({ legacy: true }, now)).details, "Recorded in earlier delivery results");
});

test("a timed invite pause and Discord 40069 get invite-pause copy even when the source is a join response", () => {
  const settings = captureCommunityInviteRestriction({ guild: { incidents_data: { invites_disabled_until: "2026-11-25T13:00:00Z" } } }, now);
  const rejection = captureCommunityInviteRestriction({ result: pausedInvitesResponse }, now);
  for (const restriction of [settings, rejection]) {
    const copy = getCommunityInviteRestrictionCopy(restriction);
    assert.equal(copy.title, "Server invite links paused");
    assert.equal(copy.action, "Recheck invite status");
    assert.match(copy.guidance, /invite pause to end/);
  }
  assert.match(getCommunityInviteRestrictionCopy(rejection).details, /Discord 40069 · HTTP 403/);
});

async function runGuildRestrictionDelivery({ guild, delaySeconds, loseLeaseOnCheck = false } = {}) {
  let clock = now;
  let guildChecks = 0;
  let canContinue = true;
  let order = { uniqid: "order", provider: "community", serverId: "guild", status: "PROCESS", added: 1, amount: 3, delay: 20,
    communityResults: [{ discordUserId: "done", state: "joined" }, { discordUserId: "a", state: "queued" }, { discordUserId: "b", state: "queued" }] };
  if (delaySeconds) Object.assign(order, { delay: delaySeconds, activeDelay: delaySeconds, nextMemberAt: new Date(clock + delaySeconds * 1_000).toISOString() });
  const requests = [];
  const query = async (sql, params = []) => {
    if (sql.startsWith("SELECT payload FROM tracked_orders")) return { rows: [{ payload: order }] };
    if (sql.startsWith("SELECT payload->>'status'")) return { rowCount: 1, rows: [{ status: order.status, delay: order.delay, added: order.added }] };
    if (sql.startsWith("UPDATE tracked_orders")) {
      if (sql.includes("jsonb_set")) order = { ...order, activeDelay: params[1], nextMemberAt: params[2] };
      else order = JSON.parse(params[1]);
    }
    if (sql.includes("UPDATE community_oauth_joins")) assert.fail("a guild restriction must not disable or release stock");
    return { rowCount: 1, rows: [] };
  };
  const scope = {
    pool: { connect: async () => ({ query, release() {} }), query }, isDiscordGuildInviteLimited,
    captureCommunityInviteRestriction: evidence => captureCommunityInviteRestriction(evidence, clock),
    Date: class extends Date { static now() { return clock; } },
    setTimeout(callback, milliseconds) { clock += milliseconds; callback(); },
    getCommunityOrderJoinMethod: () => "create_invite", normalizeCommunitySpeedProfile: () => "safe", getCommunitySpeedDelay: (_profile, delay) => delay,
    checkCommunityBotDirectGuildAccess: async () => { guildChecks += 1; canContinue = !loseLeaseOnCheck; return { accessible: true, payload: guild }; },
    createCommunityBotInvite: () => null,
    loadCommunityAccessToken: async () => "test-credential",
    requestDiscord: async (path, options) => { requests.push([path, options.method]); return pausedInvitesResponse; },
    diagnoseGuildJoinFailure: async () => assert.fail("a confirmed guild pause requires no account diagnostic"),
    isDiscordMemberAuthorizationInactive: () => false,
    getDiscordRequestFailureDetails: (_label, result) => result.payload.message
  };
  vm.runInNewContext([
    "isCommunityGuildInvitesRestricted", "isCommunityMembershipScreeningResponse", "resetCommunityResultVerification", "addCommunityGuildMember", "runCommunityOrder"
  ].map(name => fn(name).getText(ast)).join("\n") + "; this.run = runCommunityOrder;", scope);
  await scope.run(order, [{ discord_user_id: "a" }, { discord_user_id: "b" }], { guildId: "guild" }, async () => canContinue);
  return { order, requests, guildChecks, elapsed: clock - now };
}

test("Discord 40069 stops live delivery on its first rejection and keeps delivered and waiting members", async () => {
  const { order, requests, guildChecks } = await runGuildRestrictionDelivery({
    guild: { incidents_data: { invites_disabled_until: new Date(now - 1_000).toISOString() } }
  });
  assert.equal(guildChecks, 1);
  assert.deepEqual(requests, [["guilds/guild/members/a", "PUT"]]);
  assert.equal(order.status, "INVITES PAUSED");
  assert.equal(order.waitingCode, "discord_guild_invites_limited");
  assert.equal(order.added, 1);
  assert.deepEqual(order.communityResults.map(item => item.state), ["joined", "queued", "queued"]);
  assert.equal(order.inviteRestriction.discordCode, 40069);
  assert.equal(order.inviteRestriction.httpStatus, 403);
});

test("the existing bot access check pauses disabled guilds before sending a member join", async () => {
  const { order, requests, guildChecks } = await runGuildRestrictionDelivery({ guild: { features: ["INVITES_DISABLED"] } });
  assert.equal(guildChecks, 1);
  assert.deepEqual(requests, []);
  assert.equal(order.status, "INVITES PAUSED");
  assert.equal(order.inviteRestriction.source, "guild_settings");
  assert.equal(order.inviteRestriction.invitesDisabled, true);
  assert.deepEqual(order.communityResults.map(item => item.state), ["joined", "queued", "queued"]);
});

test("a timed restriction is picked up at the existing checkpoint inside a long delay", async () => {
  const until = new Date(now + 3_600_000).toISOString();
  const { order, requests, guildChecks, elapsed } = await runGuildRestrictionDelivery({
    guild: { incidents_data: { invites_disabled_until: until } }, delaySeconds: 700
  });
  assert.equal(guildChecks, 1);
  assert.deepEqual(requests, []);
  assert.equal(elapsed, 60_000);
  assert.equal(order.status, "INVITES PAUSED");
  assert.equal(order.inviteRestriction.invitesDisabledUntil, until);
  assert.equal(order.activeDelay, null);
  assert.equal(order.nextMemberAt, null);
});

test("a guild result cannot pause an order after the worker loses its lease", async () => {
  const { order, requests } = await runGuildRestrictionDelivery({ guild: { features: ["INVITES_DISABLED"] }, loseLeaseOnCheck: true });
  assert.equal(order.status, "PROCESS");
  assert.deepEqual(requests, []);
});

test("the real delivery worker preserves the original restriction evidence when putting accounts back in queue", async () => {
  const worker = fn("runCommunityOrder");
  const pause = worker.body.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === "pauseForCommunityBotIssue");
  const snapshot = captureCommunityInviteRestriction({ result: response }, now);
  let saved;
  const scope = { members: [{ discord_user_id: "a" }, { discord_user_id: "b" }], results: [{ discordUserId: "a", state: "joining" }, { discordUserId: "b", state: "queued" }],
    order: { uniqid: "order", delay: 20, speedProfile: "custom" }, added: 464, config: { guildId: "guild" },
    createCommunityBotInvite: () => "https://discord.com/oauth2/authorize", getCommunityOrderJoinMethod: () => "create_invite",
    saveCommunityProgress: async value => { saved = value; }
  };
  vm.runInNewContext(`${pause.getText(ast)}; this.run = pauseForCommunityBotIssue;`, scope);
  await scope.run(0, { status: "INVITES PAUSED", waitingCode: "discord_guild_invites_limited", details: "Server access paused.", memberDetails: "Waiting for Discord.", inviteRestriction: snapshot });
  assert.equal(saved.status, "INVITES PAUSED"); assert.equal(saved.added, 464);
  assert.equal(saved.inviteRestriction.discordCode, 400002); assert.equal(saved.inviteRestriction.httpStatus, 400);
  assert.equal(saved.inviteRestriction.added, 464); assert.equal(saved.inviteRestriction.configuredDelay, 20);
  assert.equal(saved.communityResults[0].state, "queued"); assert.equal(saved.communityResults[1].state, "queued");
});

test("the real single-member replacement saves the same restriction evidence without disabling its account", async () => {
  let saved;
  const order = { uniqid: "order", provider: "community", delay: 20, speedProfile: "custom", communityResults: [{ discordUserId: "member", state: "replacing" }, { discordUserId: "delivered", state: "joined" }] };
  const query = async (sql, params) => {
    if (sql.startsWith("SELECT payload")) return { rows: [{ payload: order }] };
    if (sql.startsWith("UPDATE tracked_orders")) saved = JSON.parse(params[1]);
    if (sql.includes("UPDATE community_oauth_joins")) assert.fail("a guild restriction must not disable a stock account");
    return { rows: [] };
  };
  const scope = { pool: { connect: async () => ({ query, release() {} }), query }, captureCommunityInviteRestriction, isDiscordGuildInviteLimited,
    normalizeCommunityJoinMethod: () => "create_invite", addCommunityGuildMember: async () => pausedInvitesResponse, loadCommunityAccessToken: async () => "test-credential",
    isCommunityMembershipScreeningResponse: () => false, isDiscordMemberAuthorizationInactive: () => false,
    createCommunityBotInvite: () => "https://discord.com/oauth2/authorize", getCommunityOrderJoinMethod: () => "create_invite" };
  vm.runInNewContext(`${fn("runCommunityReplacement").getText(ast)}; this.run = runCommunityReplacement;`, scope);
  await scope.run("order", 0, { discord_user_id: "member" }, { guildId: "guild" });
  assert.equal(saved.status, "INVITES PAUSED"); assert.equal(saved.inviteRestriction.discordCode, 40069);
  assert.equal(saved.inviteRestriction.source, "join_response"); assert.equal(saved.added, 1);
});

test("public responses remove admin restriction evidence", () => {
  const scope = { canPublicLeaveAll: () => false, getCustomerReactionSummary: () => ({}), hideCommunityLeaveInformation: value => value };
  vm.runInNewContext(`${fn("sanitizePublicCommunityOrder").getText(ast)}; this.sanitize = sanitizePublicCommunityOrder;`, scope);
  const original = { uniqid: "order", inviteRestriction: captureCommunityInviteRestriction({ result: response }, now) };
  const sanitized = scope.sanitize(original);
  assert.equal(sanitized.inviteRestriction, undefined);
  assert.equal(sanitized.uniqid, "order"); assert.ok(original.inviteRestriction);
});
