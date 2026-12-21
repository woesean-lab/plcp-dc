import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { captureCommunityInviteRestriction, isDiscordGuildInviteLimited } from "../shared/community-invite-restriction.mjs";
import { diagnoseGuildJoinFailure, discordFailureDetails, discordFailureEvidence } from "./discord-join-diagnostics.mjs";
import { createDiscordInviteRateLimitError, discordInviteCooldownUntil } from "./discord-invite-read-gate.mjs";

const source = fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
const ast = ts.createSourceFile("index.mjs", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const code = name => ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(ast);
const guildId = "123456789123456789";
const appId = "987654321987654321";
const start = Date.parse("2026-12-22T00:00:00Z");

const discordResult = (status, payload = {}) => ({ response: { ok: status >= 200 && status < 300, status }, payload });
const genericFailure = discordResult(400, { message: "400: Bad Request" });

async function runDelivery(outcomes, { invite = "valid", inviteRetryAfter = 3600, delay = 700, overrides = {}, priorResults = [] } = {}) {
  let clock = start;
  const members = outcomes.map((_, index) => ({ discord_user_id: `account-${index + 1}` }));
  let order = {
    uniqid: "order", provider: "community", serverId: guildId, serverInvite: "https://discord.gg/test-invite",
    joinMethod: "create_invite", status: "PROCESS", added: 0, amount: priorResults.length + members.length, delay,
    communityResults: [...priorResults, ...members.map(member => ({ discordUserId: member.discord_user_id, state: "queued" }))],
    ...overrides
  };
  const attempts = [];
  const inviteChecks = [];
  const stockUpdates = [];
  const updates = [];
  const outcomesByMember = new Map(members.map((member, index) => [member.discord_user_id, outcomes[index]]));
  const query = async (sql, params = []) => {
    if (sql.startsWith("SELECT payload FROM tracked_orders")) return { rows: [{ payload: structuredClone(order) }], rowCount: 1 };
    if (sql.startsWith("SELECT payload->>'status'")) return { rows: [{ status: order.status, delay: order.delay, added: order.added }], rowCount: 1 };
    if (sql.includes("UPDATE tracked_orders")) {
      if (sql.includes("jsonb_set")) order = { ...order, activeDelay: params[1] ?? null, nextMemberAt: params[2] ?? null };
      else order = JSON.parse(params[1]);
      updates.push(structuredClone(order));
    }
    if (sql.includes("UPDATE community_oauth_joins")) stockUpdates.push(params);
    return { rows: [], rowCount: 1 };
  };
  const requestDiscord = async (path, options = {}) => {
    if (path === "oauth2/@me") {
      const userId = options.headers.Authorization.replace("Bearer token-", "");
      const scopes = outcomesByMember.get(userId) === "invalid-oauth" ? ["identify"] : ["identify", "guilds.join"];
      return discordResult(200, { user: { id: userId }, application: { id: appId }, scopes });
    }
    if (path.startsWith(`guilds/${guildId}/members/`)) {
      assert.equal(options.method, "PUT");
      const userId = path.split("/").at(-1);
      attempts.push(userId);
      const outcome = outcomesByMember.get(userId);
      if (outcome === "joined") return discordResult(201);
      if (outcome === "already-member") return discordResult(204);
      if (outcome === "member-error") return discordResult(400, { code: 10013, message: "Unknown User" });
      if (outcome === "captcha") return discordResult(400, { captcha_key: ["Verification required"] });
      if (outcome === "guild-restricted") return discordResult(403, { code: 40069, message: "Invites are currently paused for this server." });
      return structuredClone(genericFailure);
    }
    if (path.startsWith("invites/")) {
      assert.equal(options.method ?? "GET", "GET");
      inviteChecks.push({ after: attempts.length, path });
      const inviteOutcome = Array.isArray(invite) ? invite[inviteChecks.length - 1] : invite;
      if (inviteOutcome === "invalid") return discordResult(404, { code: 10006, message: "Unknown Invite" });
      if (inviteOutcome === "rate-limited") return discordResult(429, { retry_after: inviteRetryAfter });
      if (inviteOutcome === "wrong-guild") return discordResult(200, { guild: { id: "111111111111111111", name: "Another server" } });
      if (inviteOutcome === "unknown") return discordResult(502, { message: "Bad Gateway" });
      return discordResult(200, { guild: { id: guildId, name: "Test server" } });
    }
    assert.fail(`Unexpected Discord request: ${path}`);
  };
  const scope = {
    URL, Error,
    pool: { query, connect: async () => ({ query, release() {} }) }, requestDiscord,
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [clock])); }
      static now() { return clock; }
    },
    setTimeout(callback, ms) { clock += ms; callback(); },
    normalizeCommunitySpeedProfile: () => "safe", getCommunitySpeedDelay: (_profile, delaySeconds) => delaySeconds,
    checkCommunityBotDirectGuildAccess: async () => ({ accessible: true, payload: { features: [] } }),
    createCommunityBotInvite: () => null,
    loadCommunityAccessToken: async member => `token-${member.discord_user_id}`,
    communityMemberPresenceCache: new Map(), updateCommunityMemberServerMembershipCache() {},
    captureCommunityInviteRestriction, isDiscordGuildInviteLimited, diagnoseGuildJoinFailure, discordFailureDetails, discordFailureEvidence,
    discordInviteCooldownUntil: (response, payload) => discordInviteCooldownUntil(response, payload, clock),
    createDiscordInviteRateLimitError: deadline => createDiscordInviteRateLimitError(deadline, clock),
    communityInvalidInviteDetails: "Discord invite could not be found. Enter a new invite to resume delivery.",
    DISCORD_INVITE_FLAG_APPLICATION_BYPASS: 1 << 3,
    describeDiscordAgeRestriction: () => ({})
  };
  const functionNames = [
    "isDiscordGuildId", "extractDiscordInviteCode", "normalizeDiscordGuildName", "resolveDiscordInviteWithBot", "createDiscordInviteNotFoundError",
    "normalizeCommunityJoinMethod", "communityJoinMethodUsesAccountToken", "getCommunityOrderJoinMethod",
    "isCommunityGuildInvitesRestricted", "isCommunityMembershipScreeningResponse", "isDiscordMemberAuthorizationInactive",
    "resetCommunityResultVerification", "getCommunityBotUnavailableStatus", "getDiscordRequestFailureDetails",
    "addCommunityGuildMember", "runCommunityOrder"
  ];
  vm.runInNewContext(`${functionNames.map(code).join("\n")}; this.run = runCommunityOrder;`, scope);
  await scope.run(structuredClone(order), members, { guildId, clientId: appId, botToken: "test-bot-token" });
  return { order, attempts, inviteChecks, stockUpdates, updates, elapsed: clock - start };
}

const failures = count => Array(count).fill("generic");
const states = order => order.communityResults.map(result => result.state);
const diagnostics = (consecutiveFailures, inviteCheck, checkedAt = null) => ({
  consecutiveFailures, inviteCheck, checkedAt: checkedAt === null ? null : new Date(checkedAt).toISOString()
});
const diagnosticScope = {};
vm.runInNewContext(`${code("getCommunityJoinFailureDiagnostics")}; this.project = getCommunityJoinFailureDiagnostics;`, diagnosticScope);
const getDiagnostics = order => structuredClone(diagnosticScope.project(order));

test("the third consecutive unexplained join error checks the saved invite and a valid invite permits delivery until the fifth", async () => {
  const { order, attempts, inviteChecks, stockUpdates, updates, elapsed } = await runDelivery([...failures(5), "joined"]);
  assert.equal(attempts.length, 5);
  assert.deepEqual(inviteChecks, [{ after: 3, path: "invites/test-invite?with_counts=true" }]);
  assert.equal(order.status, "PAUSED");
  assert.equal(order.waitingCode, "repeated_join_failures");
  assert.match(order.details, /repeated join failures/i);
  assert.deepEqual(states(order), [...Array(5).fill("failed"), "queued"]);
  assert.equal(stockUpdates.length, 5);
  assert.ok(stockUpdates.every(params => params[2] === false));
  assert.equal(elapsed, 4 * 700_000);
  assert.equal(order.activeDelay, null);
  assert.equal(order.nextMemberAt, null);
  assert.ok(updates.some(saved => saved.joinFailureStreak?.count === 2));
  assert.ok(updates.some(saved => saved.joinFailureStreak?.count === 3 && saved.joinFailureStreak.inviteChecked));
  assert.deepEqual(getDiagnostics(order), diagnostics(5, "valid", start + 2 * 700_000));
  assert.ok(updates.some(saved => getDiagnostics(saved)?.consecutiveFailures === 3
    && getDiagnostics(saved).inviteCheck === "valid"));
});

test("a confirmed missing invite stops the third failure without sending more joins", async () => {
  const { order, attempts, inviteChecks, stockUpdates } = await runDelivery([...failures(3), "joined"], { invite: "invalid" });
  assert.equal(attempts.length, 3);
  assert.equal(inviteChecks.length, 1);
  assert.equal(order.status, "PAUSED");
  assert.equal(order.waitingCode, "discord_invite_not_found");
  assert.deepEqual(states(order), ["failed", "failed", "failed", "queued"]);
  assert.equal(stockUpdates.length, 3);
  assert.deepEqual(getDiagnostics(order), diagnostics(3, "invalid", start + 2 * 700_000));
});

test("a successful delivery resets the streak and the next three qualifying failures trigger a fresh invite check", async () => {
  const { order, attempts, inviteChecks, updates } = await runDelivery([...failures(3), "joined", ...failures(5), "joined"], { delay: 0 });
  assert.deepEqual(inviteChecks.map(check => check.after), [3, 7]);
  assert.equal(attempts.length, 9);
  assert.equal(order.status, "PAUSED");
  assert.equal(order.added, 1);
  assert.deepEqual(states(order), [...Array(3).fill("failed"), "joined", ...Array(5).fill("failed"), "queued"]);
  assert.ok(updates.some(saved => saved.communityResults[3].state === "joined" && !getDiagnostics(saved)));
  assert.deepEqual(getDiagnostics(order), diagnostics(5, "valid", start));
});

test("OAuth mismatch and a member-specific Discord error interrupt a sequence of qualifying errors", async () => {
  const { order, attempts, inviteChecks } = await runDelivery([
    ...failures(2), "invalid-oauth", ...failures(2), "member-error", ...failures(2), "captcha", ...failures(2), "joined"
  ], { delay: 0 });
  assert.equal(attempts.length, 12);
  assert.deepEqual(inviteChecks, []);
  assert.equal(order.status, "PARTIAL");
  assert.equal(order.added, 1);
});

test("a saved streak survives worker restart and retains its confirmed invite check", async () => {
  const results = Array.from({ length: 2 }, (_, index) => ({ discordUserId: `previous-${index}`, state: "failed" }));
  const resumed = await runDelivery([...failures(3), "joined"], {
    delay: 0, priorResults: results, overrides: { joinFailureStreak: { count: 2, inviteChecked: false, retryAt: null } }
  });
  assert.deepEqual(resumed.inviteChecks.map(check => check.after), [1]);
  assert.equal(resumed.order.status, "PAUSED");
  assert.equal(resumed.attempts.length, 3);
  assert.deepEqual(states(resumed.order), [...Array(5).fill("failed"), "queued"]);
  assert.deepEqual(getDiagnostics(resumed.order), diagnostics(5, "valid", start));

  const checked = await runDelivery(failures(2), {
    delay: 0, priorResults: results,
    overrides: { joinFailureStreak: { count: 3, inviteChecked: true, retryAt: null } }
  });
  assert.equal(checked.attempts.length, 2);
  assert.deepEqual(checked.inviteChecks, []);
  assert.equal(checked.order.status, "PAUSED");
  assert.equal(checked.order.waitingCode, "repeated_join_failures");
  assert.deepEqual(getDiagnostics(checked.order), diagnostics(5, "unknown"));
});

test("worker recovery acts on persisted thresholds before attempting another member", async () => {
  const third = await runDelivery(["joined"], {
    invite: "invalid", delay: 0,
    overrides: { joinFailureStreak: { count: 3, inviteChecked: false, retryAt: null } }
  });
  assert.equal(third.attempts.length, 0);
  assert.deepEqual(third.inviteChecks.map(check => check.after), [0]);
  assert.equal(third.order.waitingCode, "discord_invite_not_found");
  assert.deepEqual(states(third.order), ["queued"]);

  const fifth = await runDelivery(["joined"], {
    delay: 0, overrides: { joinFailureStreak: { count: 5, inviteChecked: true, retryAt: null } }
  });
  assert.equal(fifth.attempts.length, 0);
  assert.deepEqual(fifth.inviteChecks, []);
  assert.equal(fifth.order.status, "PAUSED");
  assert.equal(fifth.order.waitingCode, "repeated_join_failures");
});

test("a rate-limited invite check is not mistaken for a missing invite and does not permit repeated failures past five", async () => {
  const { order, attempts, inviteChecks } = await runDelivery([...failures(5), "joined"], { invite: "rate-limited", delay: 0 });
  assert.equal(attempts.length, 5);
  assert.equal(inviteChecks.length, 1);
  assert.equal(order.status, "PAUSED");
  assert.equal(order.waitingCode, "repeated_join_failures");
  assert.deepEqual(getDiagnostics(order), diagnostics(5, "rate_limited", start));
});

test("a rate-limited invite check can be retried at the next failure after its wait expires", async () => {
  const { order, attempts, inviteChecks, updates } = await runDelivery([...failures(5), "joined"], {
    invite: ["rate-limited", "valid"], inviteRetryAfter: 1, delay: 2
  });
  assert.deepEqual(inviteChecks.map(check => check.after), [3, 4]);
  assert.equal(attempts.length, 5);
  assert.equal(order.waitingCode, "repeated_join_failures");
  assert.ok(updates.some(saved => getDiagnostics(saved)?.inviteCheck === "rate_limited"
    && getDiagnostics(saved).checkedAt === new Date(start + 4_000).toISOString()));
  assert.deepEqual(getDiagnostics(order), diagnostics(5, "valid", start + 6_000));
});

test("a saved invite resolving to another guild stops delivery at the third unexplained join failure", async () => {
  const { order, attempts, inviteChecks } = await runDelivery([...failures(3), "joined"], { invite: "wrong-guild", delay: 0 });
  assert.equal(attempts.length, 3);
  assert.equal(inviteChecks.length, 1);
  assert.equal(order.status, "PAUSED");
  assert.equal(order.waitingCode, "discord_invite_not_found");
  assert.deepEqual(getDiagnostics(order), diagnostics(3, "invalid", start));
});

test("orders with only a saved server ID pause at five failures without an invite request", async () => {
  const { order, attempts, inviteChecks } = await runDelivery([...failures(5), "joined"], {
    delay: 0, overrides: { serverInvite: guildId }
  });
  assert.equal(attempts.length, 5);
  assert.deepEqual(inviteChecks, []);
  assert.equal(order.status, "PAUSED");
  assert.equal(order.waitingCode, "repeated_join_failures");
  assert.deepEqual(getDiagnostics(order), diagnostics(5, "unknown"));
});

test("an inconclusive invite response records Unknown at the third failure without inventing validity or stopping before five", async () => {
  const { order, attempts, inviteChecks } = await runDelivery([...failures(5), "joined"], { invite: "unknown", delay: 2 });
  assert.equal(attempts.length, 5);
  assert.deepEqual(inviteChecks.map(check => check.after), [3]);
  assert.equal(order.waitingCode, "repeated_join_failures");
  assert.deepEqual(getDiagnostics(order), diagnostics(5, "unknown", start + 4_000));
});

test("the diagnostics projection preserves only known historical evidence and avoids inventing results or timestamps", () => {
  assert.equal(getDiagnostics({}), null);
  assert.deepEqual(getDiagnostics({ joinFailureStreak: { count: 2, inviteChecked: false, retryAt: null } }), diagnostics(2, null));
  assert.deepEqual(getDiagnostics({ joinFailureStreak: { count: 5, inviteChecked: true, retryAt: null } }), diagnostics(5, "unknown"));
  assert.deepEqual(getDiagnostics({ joinFailureStreak: { count: 5, inviteChecked: false, retryAt: start + 1_000 } }), diagnostics(5, "rate_limited"));
});

test("public order responses retain the display diagnostics and omit the internal streak", () => {
  const scope = {
    canPublicLeaveAll: () => false,
    getCustomerReactionSummary: () => ({}),
    hideCommunityLeaveInformation: value => value
  };
  vm.runInNewContext(`${code("getCommunityJoinFailureDiagnostics")}\n${code("sanitizePublicCommunityOrder")}; this.sanitize = sanitizePublicCommunityOrder;`, scope);
  const order = {
    uniqid: "order", provider: "community", status: "PAUSED", waitingCode: "repeated_join_failures",
    joinFailureStreak: { count: 5, inviteChecked: true, retryAt: null, inviteCheck: "valid", checkedAt: new Date(start).toISOString() }
  };
  const response = scope.sanitize(order);
  assert.deepEqual(structuredClone(response.joinFailureDiagnostics), diagnostics(5, "valid", start));
  assert.equal(response.joinFailureStreak, undefined);
  assert.equal(order.joinFailureStreak.count, 5);
});

test("the admin order status route returns current and historical diagnostic projections", async () => {
  const order = { uniqid: "order", provider: "community", status: "PAUSED", waitingCode: "repeated_join_failures" };
  const identity = async value => value;
  let handler;
  const scope = {
    app: { get: (_path, _auth, callback) => { handler = callback; } }, requireSession() {},
    pool: { query: async () => ({ rows: [{ payload: order }] }) },
    recoverCommunityGuildRestrictionOrder: identity, activateWaitingCommunityOrder: identity,
    reconcileCommunityPendingJoinResults: identity, hydrateCommunityOrderAvatars: identity,
    hydrateCommunityOrderCategories: identity, hydrateCommunityTransferOrigin: identity,
    readAutoReplaceSettings: async () => ({ members: 3 }), getCustomerReactionSummary: () => ({})
  };
  const route = ast.statements.find(node => ts.isExpressionStatement(node) && ts.isCallExpression(node.expression)
    && node.expression.expression.getText(ast) === "app.get" && node.expression.arguments[0]?.text === "/api/community/orders/:uniqid/status");
  vm.runInNewContext(`${code("getCommunityJoinFailureDiagnostics")}\n${route.getText(ast)}`, scope);

  for (const [streak, expected] of [
    [{ count: 5, inviteChecked: true, retryAt: null, inviteCheck: "valid", checkedAt: new Date(start).toISOString() }, diagnostics(5, "valid", start)],
    [{ count: 5, inviteChecked: true, retryAt: null }, diagnostics(5, "unknown")],
    [null, null]
  ]) {
    order.joinFailureStreak = streak;
    const res = { set() { return this; }, json(body) { this.body = body; } };
    await handler({ params: { uniqid: order.uniqid } }, res, error => { throw error; });
    assert.deepEqual(structuredClone(res.body.joinFailureDiagnostics), expected);
  }
});

test("explicit Discord invite restrictions still stop before the repeated-error threshold", async () => {
  const { order, attempts, inviteChecks, stockUpdates } = await runDelivery(["guild-restricted", "joined"], { delay: 0 });
  assert.equal(attempts.length, 1);
  assert.deepEqual(inviteChecks, []);
  assert.equal(order.status, "INVITES PAUSED");
  assert.equal(order.waitingCode, "discord_guild_invites_limited");
  assert.deepEqual(states(order), ["queued", "queued"]);
  assert.equal(stockUpdates.length, 0);
});
