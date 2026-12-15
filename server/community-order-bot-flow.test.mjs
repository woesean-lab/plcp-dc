import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { canRecoverBotOrderFromStoredGuild, COMMUNITY_INVITE_CHECK_RATE_LIMITED_CODE } from "../shared/community-server-queue.mjs";
import { communityBotAccessWaitingCodes } from "./community-server-queue.mjs";

const source = fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
const ast = ts.createSourceFile("index.mjs", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const code = name => ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(ast);
const guildId = "123456789012345678";
const stockId = "234567890123456789";
const clientId = "345678901234567890";
const userId = "456789012345678901";

function fixture({ waiting = false, paused = false, stockCount = 1, defaultUseForNewOrders = false, targetError = null, verifierToken } = {}) {
  const calls = [];
  const member = { discord_user_id: userId, username: "Member", category_id: "offline", encrypted_account_token: "encrypted-account" };
  const query = async (sql, args = []) => {
    calls.push({ sql, args });
    if (sql.includes("FROM community_stock_categories")) return { rowCount: 1, rows: [{ id: "offline", name: "Offline", join_methods: ["create_invite", "directly"] }] };
    if (sql.includes("FROM community_oauth_joins")) return { rowCount: stockCount, rows: stockCount ? [member] : [] };
    return { rowCount: 1, rows: [] };
  };
  const client = { query, release() { calls.push({ sql: "RELEASE" }); } };
  const scope = {
    async requireDiscordOrderAgeAcknowledgement(_req, _res, config, verifiedServer) {
      calls.push({ sql: "CHECK_AGE", botToken: config.botToken, verifiedServer });
      return true;
    },
    console, Date, pool: { query, connect: async () => client },
    getCommunityOAuthConfig: async () => ({ configured: true, guildId: stockId, clientId: "shared", botToken: "stock-bot" }),
    inviteVerificationBotSettings: { resolve: async base => verifierToken ? { ...base, clientId: "verifier", botToken: verifierToken } : base },
    async resolveCreateInviteOrderTarget(invite, botToken) {
      calls.push({ sql: "VERIFY_TARGET", invite, botToken });
      if (targetError) throw targetError;
      return { guildId, guildName: "Nova", ageRestricted: true };
    },
    loadCommunityBotSafe: async () => ({ name: "Armut" }),
    botOrderSettings: { read: async () => ({ defaultUseForNewOrders }) },
    orderBotService: {
      async prepare(input, base, options) {
        calls.push({ sql: "PREPARE", input, options });
        return { configured: true, orderBotId: options.orderId, clientId, guildId: base.guildId, clientSecret: input.clientSecret, botToken: input.botToken, botName: "Nova" };
      },
      async save(connection, config) { assert.equal(connection, client); calls.push({ sql: "SAVE_BOT", config }); }
    },
    communityBotPool: {
      async grantUserIds() { return [userId]; },
      async acquire(options) { calls.push({ sql: "ACQUIRE_POOL", options }); return options.includeDefault ? { ...options.base, isDefault: true, botName: "Default bot" } : { configured: true, clientId, poolBotId: clientId, orderBotId: options.orderId, guildId: options.base.guildId, botName: "Pool bot", oauthOnly: true }; },
      async release(orderId) { calls.push({ sql: "RELEASE_POOL", orderId }); }
    },
    async resolveConfiguredCommunityInvite(invite, options) {
      calls.push({ sql: "RESOLVE", invite, options });
      return { config: { ...(options.configOverride || { clientId: "shared", guildId: stockId }), guildId },
        serverInfo: { guildId, guildName: "Nova" }, waitingForBot: waiting, invitesPaused: paused, botInvite: "https://example.com/bot" };
    },
    isCommunityServiceType: () => true, normalizeCommunitySpeedProfile: () => "safe",
    isDiscordGuildId: value => /^\d{16,22}$/.test(String(value)),
    normalizeCommunityJoinMethod: value => value || "create_invite", normalizeSubmittedDiscordResolution: () => ({ guildId }),
    parseCommunityCategoryJoinMethods: value => value, getCommunityStockTypeFromService: () => "offline", parseCommunityCategoryId: value => value,
    validateCustomerReactionLimit: () => 0, createCommunityOrderId: () => "order-one",
    loadCommunityUnavailableUserIds: async () => [], communityJoinMethodUsesAccountToken: () => false,
    interleaveCommunityMembers: groups => groups.flat(),
    async processCommunityOrder(order, members, config) { calls.push({ sql: "PROCESS", order, members, config }); },
    communityServerQueue: { prepare: async order => order },
    saveTrackedOrderPayload: async () => {}, loadDcordApiKey: async () => { calls.push({ sql: "DCORD_KEY" }); },
    loadSalta7ApiKey: async () => { calls.push({ sql: "SALTA_KEY" }); }
  };
  vm.runInNewContext(`${code("createCommunityOrder")};this.create = createCommunityOrder;`, scope);
  const res = { statusCode: 200, status(value) { this.statusCode = value; return this; }, json(value) { this.body = value; return this; } };
  const req = { protocol: "https", get: () => "console.example.com", body: { service: "COMMUNITY-OFFLINE", id: "invite", amount: 1, delay: 1,
    newBot: { botToken: "new-private-bot-token", clientSecret: "new-private-client-secret" } } };
  return { calls, res, req, run: () => scope.create(req, res, error => { throw error; }) };
}

test("Members creation uses Settings-managed auto-replace without a per-order checkbox", async () => {
  for (const autoReplace of [undefined, false]) {
    const f = fixture();
    f.req.body.autoReplace = autoReplace;
    await f.run();
    assert.equal(f.res.statusCode, 200);
    assert.equal(f.calls.find(call => call.sql === "PROCESS").order.autoReplace, true);
  }
});

test("Create Invite uses the server-verified destination for age checks and delivery", async () => {
  const f = fixture();
  delete f.req.body.newBot;
  f.req.body.resolvedGuildId = stockId;
  f.req.body.resolvedGuildName = "Unverified";
  f.req.body.ageRestricted = false;
  await f.run();

  assert.equal(f.res.statusCode, 200);
  assert.deepEqual(f.calls[0], { sql: "VERIFY_TARGET", invite: "invite", botToken: "stock-bot" });
  const verifiedServer = f.calls[1].verifiedServer;
  assert.equal(f.calls[1].sql, "CHECK_AGE");
  assert.deepEqual(verifiedServer, { guildId, guildName: "Nova", ageRestricted: true });
  assert.strictEqual(f.calls.find(call => call.sql === "RESOLVE").options.resolvedServerInfo, verifiedServer);
  const order = f.calls.find(call => call.sql === "PROCESS").order;
  assert.equal(order.serverId, guildId);
  assert.equal(order.serverInvite, "invite");
});

test("Create Invite accepts a server ID without looking up an invite", async () => {
  const f = fixture();
  delete f.req.body.newBot;
  f.req.body.id = ` ${guildId} `;
  await f.run();

  assert.equal(f.res.statusCode, 200);
  assert.equal(f.calls.some(call => call.sql === "VERIFY_TARGET"), false);
  assert.equal(f.calls.find(call => call.sql === "RESOLVE").invite, guildId);
  assert.equal(f.calls.find(call => call.sql === "PROCESS").order.serverId, guildId);
});

test("the selected invite verifier checks a new Members order while stock and delivery keep their own bots", async () => {
  const f = fixture({ verifierToken: "verification-bot" });
  delete f.req.body.newBot;
  await f.run();

  assert.equal(f.res.statusCode, 200);
  assert.equal(f.calls.find(call => call.sql === "VERIFY_TARGET").botToken, "verification-bot");
  assert.equal(f.calls.find(call => call.sql === "CHECK_AGE").botToken, "verification-bot");
  assert.equal(f.calls.find(call => call.sql === "RESOLVE").options.inviteBotToken, "verification-bot");
  assert.equal(f.calls.find(call => call.sql === "ACQUIRE_POOL").options.base.botToken, "stock-bot");
  assert.equal(f.calls.find(call => call.sql === "PROCESS").config.poolBotId, clientId);
  assert.equal(f.calls.find(call => call.sql === "PROCESS").order.botApplicationId, clientId);
  assert.ok(!JSON.stringify(f.res.body).includes("verification-bot"));
});

test("a rate-limited Create Invite target stops creation before checking stock or assigning a bot", async () => {
  const targetError = Object.assign(new Error("Discord invite lookup is rate limited."), { statusCode: 429 });
  const f = fixture({ targetError });
  delete f.req.body.newBot;
  f.req.body.resolvedGuildId = stockId;

  await assert.rejects(f.run(), error => error === targetError);
  assert.deepEqual(f.calls, [{ sql: "VERIFY_TARGET", invite: "invite", botToken: "stock-bot" }]);
});

test("Members status reflects live Settings rather than the legacy order flag", async () => {
  let handler, members = 0;
  const order = { uniqid: "legacy-members", provider: "community", status: "PARTIAL", autoReplace: false };
  const identity = async value => value;
  const scope = {
    app: { get: (_path, _auth, callback) => { handler = callback; } }, requireSession() {},
    pool: { query: async () => ({ rows: [{ payload: order }] }) },
    recoverCommunityGuildRestrictionOrder: identity, activateWaitingCommunityOrder: identity,
    reconcileCommunityPendingJoinResults: identity, hydrateCommunityOrderAvatars: identity, hydrateCommunityOrderCategories: identity, hydrateCommunityTransferOrigin: identity,
    readAutoReplaceSettings: async () => ({ members, boosts: 3 }), getCustomerReactionSummary: () => ({})
  };
  const route = ast.statements.find(node => ts.isExpressionStatement(node) && ts.isCallExpression(node.expression)
    && node.expression.expression.getText(ast) === "app.get" && node.expression.arguments[0]?.text === "/api/community/orders/:uniqid/status");
  vm.runInNewContext(route.getText(ast), scope);
  for (const limit of [0, 3, 0]) {
    members = limit;
    const res = { set() { return this; }, json(body) { this.body = body; } };
    await handler({ params: { uniqid: order.uniqid } }, res, error => { throw error; });
    assert.equal(res.body.autoReplace, limit > 0);
    assert.equal(order.autoReplace, false);
  }
});

test("new bot creation binds encrypted configuration atomically and starts only with account-token stock", async () => {
  const { calls, res, run } = fixture();
  await run();
  assert.equal(res.statusCode, 200);
  const selected = calls.find(call => call.sql.includes("FROM community_oauth_joins"));
  assert.equal(selected.args[4], true);
  const inserted = JSON.parse(calls.find(call => call.sql.includes("INSERT INTO tracked_orders")).args[1]);
  assert.equal(inserted.customBot, true);
  assert.equal(inserted.botApplicationId, clientId);
  assert.equal(inserted.botName, "Nova");
  assert.ok(!JSON.stringify(inserted).includes("private"));
  assert.ok(!JSON.stringify(res.body).includes("private"));
  const savedIndex = calls.findIndex(call => call.sql === "SAVE_BOT");
  const commitIndex = calls.findIndex(call => call.sql === "COMMIT");
  const processIndex = calls.findIndex(call => call.sql === "PROCESS");
  assert.ok(savedIndex < commitIndex && commitIndex < processIndex);
  assert.equal(calls[processIndex].config.orderBotId, "order-one");
  assert.equal(calls[processIndex].config.clientId, clientId);
  assert.equal(calls.find(call => call.sql === "PREPARE").options.redirectUri, "https://console.example.com/api/community/oauth/callback");
});

test("waiting and restricted orders persist their bot without starting account authorizations or delivery", async () => {
  for (const options of [{ waiting: true }, { paused: true }]) {
    const { calls, run } = fixture(options);
    await run();
    assert.ok(calls.some(call => call.sql === "SAVE_BOT"));
    assert.ok(!calls.some(call => call.sql === "PROCESS"));
  }
});

test("insufficient reauthorizable stock rolls back without persisting the bot or starting delivery", async () => {
  const { calls, res, run } = fixture({ stockCount: 0 });
  await run();
  assert.equal(res.statusCode, 409);
  assert.ok(calls.some(call => call.sql === "ROLLBACK"));
  assert.ok(!calls.some(call => call.sql === "SAVE_BOT" || call.sql === "PROCESS"));
});

test("omitting the old checkbox automatically assigns a pool bot without including the default bot", async () => {
  const { calls, req, run, res } = fixture(); delete req.body.newBot;
  await run();
  assert.equal(res.statusCode, 200);
  assert.equal(calls.find(call => call.sql === "ACQUIRE_POOL").options.includeDefault, false);
  assert.equal(calls.find(call => call.sql === "PROCESS").config.poolBotId, clientId);
  const order = JSON.parse(calls.find(call => call.sql.includes("INSERT INTO tracked_orders")).args[1]);
  assert.equal(order.automaticBot, true); assert.equal(order.customBot, true); assert.equal(order.botApplicationId, clientId);
  assert.equal(order.oauthOnly, true);
  assert.equal(calls.find(call => call.sql === "SAVE_BOT").config.oauthOnly, true);
  assert.equal(calls.filter(call => call.sql === "RELEASE_POOL").length, 1);
});

test("pool orders pin their selected bot and release the reservation after committing the order", async () => {
  const { calls, req, run } = fixture();
  delete req.body.newBot; req.body.useBotPool = true;
  await run();
  const order = JSON.parse(calls.find(call => call.sql.includes("INSERT INTO tracked_orders")).args[1]);
  assert.equal(order.poolBotId, clientId);
  assert.equal(order.botApplicationId, clientId);
  assert.equal(order.customBot, true);
  assert.equal(calls.find(call => call.sql === "PROCESS").config.poolBotId, clientId);
  assert.equal(calls.find(call => call.sql.includes("FROM community_oauth_joins")).args[4], true);
  assert.ok(calls.findIndex(call => call.sql === "COMMIT") < calls.findIndex(call => call.sql === "RELEASE_POOL"));
});

test("failed pool orders release reservations without saving credentials or starting delivery", async () => {
  const { calls, req, res, run } = fixture({ stockCount: 0 });
  delete req.body.newBot; req.body.useBotPool = true;
  await run();
  assert.equal(res.statusCode, 409);
  assert.equal(calls.filter(call => call.sql === "RELEASE_POOL").length, 1);
  assert.ok(!calls.some(call => call.sql === "SAVE_BOT" || call.sql === "PROCESS"));
});

test("invalid pool flags and mixed selection are rejected before acquiring a bot", async () => {
  for (const flag of [true, "yes"]) {
    const { calls, req, res, run } = fixture();
    req.body.useBotPool = flag;
    await run();
    assert.equal(res.statusCode, 400);
    assert.ok(!calls.some(call => call.sql === "ACQUIRE_POOL"));
  }
});

test("new bot-based orders always use automatic load assignment even with the old flag off", async () => {
  const { calls, req, run, res } = fixture(); delete req.body.newBot; req.body.useBotPool = false;
  await run(); assert.equal(res.statusCode, 200);
  const assignment = calls.find(call => call.sql === "ACQUIRE_POOL"); assert.ok(assignment); assert.equal(assignment.options.includeDefault, false);
  assert.equal(res.body.botApplicationId, clientId); assert.equal(res.body.botName, "Pool bot"); assert.equal(res.body.automaticBot, true);
});

test("Directly pins Dcord or Salta and requires only the selected service key without reserving a bot", async () => {
  for (const provider of [undefined, "salta7", "dcord"]) {
    const { calls, req, run, res } = fixture(); delete req.body.newBot; req.body.joinMethod = "directly";
    req.body.directJoinProvider = provider;
    await run();
    assert.ok(!calls.some(call => call.sql === "ACQUIRE_POOL" || call.sql === "RELEASE_POOL" || call.sql === "SAVE_BOT"));
    assert.equal(calls.filter(call => call.sql === "SALTA_KEY").length, provider === "dcord" ? 0 : 1);
    assert.equal(calls.filter(call => call.sql === "DCORD_KEY").length, provider === "dcord" ? 1 : 0);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.directJoinProvider, provider || "salta7");
    assert.equal(calls.find(call => call.sql === "PROCESS").order.directJoinProvider, provider || "salta7");
  }
});

test("removed and unknown Directly providers are rejected before any stock or bot allocation", async () => {
  for (const directJoinProvider of ["pulcip", "other", null]) {
    const f = fixture(); delete f.req.body.newBot;
    f.req.body.joinMethod = "directly"; f.req.body.directJoinProvider = directJoinProvider;
    await f.run(); assert.equal(f.res.statusCode, 400); assert.equal(f.calls.length, 0);
  }
});

test("waiting automatic orders keep their selected bot without starting delivery", async () => {
  for (const state of [{ waiting: true }, { paused: true }]) {
    const { calls, req, run, res } = fixture(state); delete req.body.newBot;
    await run(); assert.equal(res.statusCode, 200);
    assert.equal(res.body.automaticBot, true); assert.ok(!calls.some(call => call.sql === "PROCESS"));
    assert.equal(calls.some(call => call.sql === "SAVE_BOT"), true);
    assert.equal(calls.filter(call => call.sql === "RELEASE_POOL").length, 1);
  }
});

test("automatically assigned default orders cannot silently switch applications after settings changes", async () => {
  const loads = [];
  const scope = { loadEncryptedSetting: async () => "{}", normalizeCommunityOAuthConfig: () => ({ clientId: "new-default" }),
    orderBotService: { load: async (order, config) => { loads.push(order); return config; } } };
  const load = vm.runInNewContext(`(${code("getCommunityOAuthConfig")})`, scope);
  await assert.rejects(load({ automaticBot: true, botApplicationId: "original-default" }), error => error.statusCode === 409);
  assert.equal(loads.length, 0);
  assert.equal((await load({ automaticBot: true, botApplicationId: "new-default" })).clientId, "new-default");
  await load({ customBot: true, automaticBot: true, botApplicationId: clientId });
  assert.equal(loads.length, 2, "custom/pool orders still resolve their saved application binding");
});

test("new orders use the persisted default participation setting without pinning all assignments to it", async () => {
  const { calls, req, run, res } = fixture({ defaultUseForNewOrders: true }); delete req.body.newBot;
  await run(); assert.equal(res.statusCode, 200);
  assert.equal(calls.find(call => call.sql === "ACQUIRE_POOL").options.includeDefault, true);
  assert.equal(calls.find(call => call.sql === "PROCESS").config.clientId, "shared");
  assert.equal(calls.find(call => call.sql.includes("FROM community_oauth_joins")).args[4], false, "default delivery uses its own shared OAuth records");
  assert.equal(res.body.botName, "Armut"); assert.ok(!calls.some(call => call.sql === "SAVE_BOT"));
});

const invalidInvite = Object.assign(new Error("Discord invite could not be found."), { code: "discord_invite_not_found", statusCode: 400 });
const invalidInviteDetails = "Discord invite could not be found. Enter a new invite to resume delivery.";
const inviteCode = value => String(value ?? "").split("/").at(-1);

function activationFixture(original, { discordResult = { guildId }, publicInviteError, configuredTargetError, guildAccess = [], guildRestricted = true, resumeMembers = [] } = {}) {
  let now = 10_000;
  let persisted = original;
  const checkedGuilds = [], checkedInvites = [], publicInviteChecks = [], configuredTargets = [], saved = [], started = [];
  const scope = {
    Date: class extends Date { static now() { return now; } },
    canRecoverBotOrderFromStoredGuild,
    COMMUNITY_INVITE_CHECK_RATE_LIMITED_CODE,
    communityBotAccessWaitingCodes,
    communityInvalidInviteDetails: invalidInviteDetails,
    communityServerQueue: { prepare: async () => persisted },
    getCommunityOAuthConfig: async () => ({ configured: true, clientId, guildId: stockId }),
    normalizeCommunityOAuthConfig: value => value,
    getCommunityOrderJoinMethod: order => order.joinMethod,
    isDiscordGuildId: value => /^\d{17,20}$/.test(value),
    extractDiscordInviteCode: inviteCode,
    createCommunityBotInvite: () => "https://example.com/bot",
    async checkCommunityBotDirectGuildAccess(bot, id) {
      assert.equal(bot.guildId, guildId);
      checkedGuilds.push(id);
      return guildAccess.shift() ?? assert.fail("Unexpected guild check");
    },
    resolveDiscordInviteWithBot: async value => {
      checkedInvites.push(value);
      if (discordResult instanceof Error) throw discordResult;
      return discordResult;
    },
    resolveDiscordInvite: async value => {
      publicInviteChecks.push(value);
      if (publicInviteError) throw publicInviteError;
      assert.fail("Unexpected public invite check");
    },
    resolveConfiguredCommunityInvite: async target => {
      configuredTargets.push(target);
      if (configuredTargetError) throw configuredTargetError;
      assert.fail("Unexpected configured invite check");
    },
    isCommunityGuildInvitesRestricted: () => guildRestricted,
    captureCommunityInviteRestriction: () => ({}),
    ensureCommunityApplyToJoin: async (_config, id) => assert.equal(id, guildId),
    createCommunityExperimentalServerInvite: async (_config, id) => {
      assert.equal(id, guildId);
      return "https://discord.gg/bot-created-invite";
    },
    loadCommunityAtServerCapacityUserIds: async () => [], communityJoinMethodUsesAccountToken: () => false,
    getCommunityResultAllocation: () => null,
    processCommunityOrder: async (order, members, config) => started.push({ order, members, guildId: config.guildId }),
    pool: { connect: async () => ({ release() {}, query: async (sql, params = []) => {
      if (["BEGIN", "COMMIT"].includes(sql)) return {};
      if (sql.startsWith("SELECT payload FROM tracked_orders")) return { rows: [{ payload: persisted }] };
      if (sql.includes("FROM community_oauth_joins")) {
        assert.equal(params[0], guildId);
        assert.deepEqual(Array.from(params[1]), resumeMembers.map(member => member.discord_user_id));
        return { rows: resumeMembers };
      }
      if (sql.startsWith("UPDATE tracked_orders")) {
        persisted = JSON.parse(params[1]);
        return {};
      }
      assert.fail(`Unexpected activation query ${sql}`);
    } }), query: async (sql, [id, changes, status, invite, waitingCode, serverId, recoveryRetryAt]) => {
      assert.equal(id, original.uniqid);
      if (sql.startsWith("SELECT")) return { rows: [{ payload: persisted }] };
      assert.match(sql, /payload->>'status' = \$3/);
      assert.match(sql, /payload->>'serverInvite' IS NOT DISTINCT FROM \$4/);
      if (persisted.status !== status || persisted.serverInvite !== invite || persisted.waitingCode !== waitingCode || persisted.serverId !== serverId
        || (persisted.recoveryRetryAt == null ? null : String(persisted.recoveryRetryAt)) !== recoveryRetryAt) {
        return { rows: [] };
      }
      persisted = { ...persisted, ...JSON.parse(changes) };
      saved.push(persisted);
      return { rows: [{ payload: persisted }] };
    } }
  };
  const activate = vm.runInNewContext(["updateWaitingCommunityActivation", "pauseCommunityActivationForInvalidInvite", "isCommunityRecoveryDeferred",
    "deferCommunityInviteRecovery", "activateWaitingCommunityOrder"]
    .map(code).join("\n") + "\nactivateWaitingCommunityOrder;", scope);
  return { activate, checkedGuilds, checkedInvites, publicInviteChecks, configuredTargets, saved, started, advance(ms = 5_000) { now += ms; }, setStored(order) { persisted = order; } };
}

const waitingInviteOrder = { provider: "community", uniqid: "invite-resume", status: "WAITING", waitingCode: "discord_missing",
  joinMethod: "create_invite", serverId: guildId, serverInvite: "discord.gg/customer-invite", botApplicationId: clientId, botInvite: "https://example.com/bot" };

test("a waiting Create Invite order uses its saved server ID if the original invite was deleted", async () => {
  const member = { discord_user_id: userId, category_id: "offline" };
  const order = { ...waitingInviteOrder, amount: 1, added: 0, communityResults: [{ discordUserId: userId, state: "queued" }] };
  const f = activationFixture(order, {
    discordResult: invalidInvite, guildAccess: [{ accessible: false, status: 404 }, { accessible: true, payload: { name: "Nova" } }],
    guildRestricted: false, resumeMembers: [member]
  });
  const waiting = await f.activate(order);
  assert.equal(waiting.status, "WAITING");
  assert.equal(waiting.waitingCode, "discord_404");
  f.advance();
  const active = await f.activate(waiting);
  assert.equal(active.status, "PROCESS");
  assert.equal(active.serverInvite, order.serverInvite);
  assert.deepEqual(f.checkedGuilds, [guildId, guildId]);
  assert.deepEqual(f.checkedInvites, []);
  assert.deepEqual(f.publicInviteChecks, []);
  assert.deepEqual(f.started.map(start => [start.guildId, start.members]), [[guildId, [member]]]);
});

test("a waiting Experimental Join order checks only the saved target guild", async () => {
  const member = { discord_user_id: userId, category_id: "offline" };
  const order = { ...waitingInviteOrder, joinMethod: "experimental_join", amount: 1, added: 0,
    communityResults: [{ discordUserId: userId, state: "queued" }] };
  const f = activationFixture(order, { discordResult: invalidInvite, guildRestricted: false, resumeMembers: [member],
    guildAccess: [{ accessible: false, status: 404 }, { accessible: true, payload: { name: "Nova" } }] });
  const waiting = await f.activate(order);
  assert.equal(waiting.waitingCode, "discord_404");
  assert.equal(await f.activate(waiting), waiting);
  assert.deepEqual(f.checkedGuilds, [guildId]);
  f.advance();
  const active = await f.activate(waiting);
  assert.equal(active.status, "PROCESS");
  assert.equal(active.serverInvite, "https://discord.gg/bot-created-invite");
  assert.equal(active.serverInviteCreatedByBot, true);
  assert.deepEqual(f.checkedGuilds, [guildId, guildId]);
  assert.deepEqual([...f.checkedInvites, ...f.publicInviteChecks, ...f.configuredTargets], []);
  assert.deepEqual(f.started.map(start => [start.guildId, start.members]), [[guildId, [member]]]);
});

test("a matching bot Gateway event starts delivery immediately without a guild or invite REST lookup", async () => {
  const member = { discord_user_id: userId, category_id: "offline" };
  const order = { ...waitingInviteOrder, amount: 1, added: 0, communityResults: [{ discordUserId: userId, state: "queued" }] };
  const f = activationFixture(order, { discordResult: invalidInvite, guildRestricted: false, resumeMembers: [member] });
  assert.equal(await f.activate(order, { statusRead: true }), order);
  assert.equal(await f.activate(order, { botGuild: { botId: userId, guild: { id: guildId } } }), order);
  assert.equal(await f.activate(order, { botGuild: { botId: clientId, guild: { id: stockId } } }), order);
  const event = { botGuild: { botId: clientId, guild: { id: guildId, name: "Nova" } } };
  const active = await f.activate(order, event);
  assert.equal(active.status, "PROCESS");
  assert.equal((await f.activate(order, event)).status, "PROCESS");
  assert.deepEqual([...f.checkedGuilds, ...f.checkedInvites, ...f.publicInviteChecks, ...f.configuredTargets], []);
  assert.deepEqual(f.started.map(start => [start.guildId, start.members]), [[guildId, [member]]]);
});

test("bot Gateway events respect queued, paused and invite-restricted orders", async () => {
  const event = { botGuild: { botId: clientId, guild: { id: guildId } } };
  for (const patch of [{ status: "PAUSED" }, { waitingCode: "server_order_queue" }, { joinMethod: "directly" },
    { recoveryRetryAt: 60_000 }]) {
    const order = { ...waitingInviteOrder, ...patch };
    const f = activationFixture(order);
    assert.equal(await f.activate(order, event), order);
    assert.deepEqual([...f.checkedGuilds, ...f.checkedInvites, ...f.publicInviteChecks, ...f.configuredTargets], []);
  }
  const f = activationFixture(waitingInviteOrder);
  assert.equal((await f.activate(waitingInviteOrder, event)).status, "INVITES PAUSED");
  assert.deepEqual([...f.checkedGuilds, ...f.started], []);
});

test("a legacy bot order without a saved server ID makes no invite lookup", async () => {
  const order = { ...waitingInviteOrder, serverId: null };
  const f = activationFixture(order, { configuredTargetError: invalidInvite });
  assert.equal(await f.activate(order), order);
  assert.deepEqual([...f.checkedGuilds, ...f.checkedInvites, ...f.publicInviteChecks, ...f.configuredTargets], []);
});

test("a recovering Create Invite order with progress checks the pinned guild during an invite rate limit", async () => {
  const completedUserId = "567890123456789012";
  const order = { ...waitingInviteOrder, status: "RECOVERING", waitingCode: "server_restart_resume", added: 1, amount: 2,
    communityResults: [{ discordUserId: completedUserId, state: "joined" }, { discordUserId: userId, state: "queued" }] };
  const limit = Object.assign(new Error("Discord rate limited the invite"), { statusCode: 429, retryAfterSeconds: 76_515 });
  const member = { discord_user_id: userId, category_id: "offline" };
  const guildAccess = { accessible: true, payload: { name: "Nova" } };
  const f = activationFixture(order, { discordResult: limit, guildAccess: [guildAccess], guildRestricted: false, resumeMembers: [member] });
  const current = await f.activate(order);
  assert.equal(current.status, "PROCESS");
  assert.equal(current.added, 1);
  assert.equal(current.communityResults[0].state, "joined");
  assert.deepEqual(f.started.map(start => [start.guildId, start.members]), [[guildId, [member]]]);
  assert.deepEqual(f.checkedInvites, []);
  assert.deepEqual(f.checkedGuilds, [guildId]);

  const restricted = activationFixture(order, { discordResult: limit, guildAccess: [guildAccess] });
  assert.equal((await restricted.activate(order)).status, "INVITES PAUSED", "the existing guild restriction check still applies");
  assert.deepEqual(restricted.started, []);

  const knownInvalid = { ...order, waitingCode: invalidInvite.code };
  const blocked = activationFixture(knownInvalid);
  assert.equal((await blocked.activate(knownInvalid)).status, "PAUSED");
  assert.deepEqual(blocked.checkedGuilds, []);
});

test("a new Create Invite order can recover on the saved guild before its first delivery", async () => {
  const member = { discord_user_id: userId, category_id: "offline" };
  const limit = Object.assign(new Error("Discord rate limited the invite"), { statusCode: 429, retryAfterSeconds: 76_515 });
  const recovering = { ...waitingInviteOrder, status: "RECOVERING", added: 0, amount: 1,
    communityResults: [{ discordUserId: userId, state: "queued" }] };
  for (const retry of [
    { waitingCode: "server_restart_resume" },
    { waitingCode: "server_queue_ready" },
    { waitingCode: COMMUNITY_INVITE_CHECK_RATE_LIMITED_CODE, recoveryRetryAt: 76_525_000 }
  ]) {
    const order = { ...recovering, ...retry };
    const f = activationFixture(order, {
      discordResult: limit, guildAccess: [{ accessible: true, payload: { name: "Nova" } }],
      guildRestricted: false, resumeMembers: [member]
    });
    const active = await f.activate(order);
    assert.equal(active.status, "PROCESS");
    assert.equal(active.added, 0);
    assert.equal(active.recoveryRetryAt, null);
    assert.equal(active.activationVerifiedInvite, undefined);
    assert.deepEqual(f.checkedInvites, []);
    assert.deepEqual(f.checkedGuilds, [guildId]);
    assert.deepEqual(f.started.map(start => [start.guildId, start.members]), [[guildId, [member]]]);
  }
});

test("invite and guild rate limits keep recovery waiting until the respective Discord deadline", async () => {
  const order = { ...waitingInviteOrder, status: "RECOVERING", waitingCode: "server_restart_resume", added: 34 };
  const directly = { ...order, joinMethod: "directly" };
  const limit = Object.assign(new Error("Discord rate limited the invite"), { statusCode: 429, retryAfterSeconds: 76_515 });
  const invite = activationFixture(directly, { discordResult: limit });
  const blockedInvite = await invite.activate(directly);
  assert.equal(blockedInvite.waitingCode, COMMUNITY_INVITE_CHECK_RATE_LIMITED_CODE);
  assert.equal(blockedInvite.recoveryRetryAt, 76_525_000);
  const restarted = activationFixture(blockedInvite);
  assert.equal(await restarted.activate(blockedInvite), blockedInvite);
  assert.deepEqual(restarted.checkedInvites, []);

  const recovering = { ...order, added: 0, waitingCode: COMMUNITY_INVITE_CHECK_RATE_LIMITED_CODE, recoveryRetryAt: 76_525_000 };
  const guild = activationFixture(recovering, { guildAccess: [{ accessible: false, status: 429, retryAt: 75_000 }, { accessible: true, payload: {} }] });
  const blockedGuild = await guild.activate(recovering);
  assert.equal(blockedGuild.waitingCode, "discord_429");
  assert.equal(blockedGuild.recoveryRetryAt, 75_000);
  guild.advance(64_999);
  assert.equal(await guild.activate(blockedGuild), blockedGuild);
  assert.deepEqual(guild.checkedGuilds, [guildId]);
  guild.advance(1);
  const checked = await guild.activate(blockedGuild);
  assert.equal(checked.status, "INVITES PAUSED");
  assert.equal(checked.recoveryRetryAt, null);
  assert.deepEqual(guild.checkedGuilds, [guildId, guildId]);
  assert.deepEqual(guild.checkedInvites, []);
});

test("a confirmed missing invite pauses Directly delivery and survives Monitor reloads without new Discord calls", async () => {
  const order = { ...waitingInviteOrder, joinMethod: "directly", added: 1, activeDelay: 5,
    communityResults: [{ state: "joined" }, { state: "queued" }] };
  const f = activationFixture(order, { discordResult: invalidInvite });
  const paused = await f.activate(order);
  assert.equal(paused.status, "PAUSED");
  assert.equal(paused.waitingCode, invalidInvite.code);
  assert.equal(paused.details, invalidInviteDetails);
  assert.equal(paused.activeDelay, null);
  assert.equal(paused.added, 1);
  assert.deepEqual(paused.communityResults, order.communityResults);
  f.advance();
  assert.equal(await f.activate(paused), paused);
  assert.equal(await activationFixture(paused, { discordResult: invalidInvite }).activate(paused), paused);
  assert.deepEqual(f.checkedInvites, [order.serverInvite]);
  assert.deepEqual(f.checkedGuilds, []);
  assert.deepEqual(f.saved, [paused]);
});

test("a transient invite rejection waits before another Monitor lookup, including after reload", async () => {
  const order = { ...waitingInviteOrder, joinMethod: "directly", added: 800, amount: 1000,
    communityResults: [{ state: "joined" }, { state: "queued" }] };
  const publicInviteError = Object.assign(new Error("Discord invite could not be resolved right now."), {
    statusCode: 502, code: "discord_invite_lookup_unavailable"
  });
  const options = { discordResult: null, publicInviteError };
  const original = activationFixture(order, options);
  const deferred = await original.activate(order);
  assert.equal(deferred.status, "WAITING");
  assert.equal(deferred.waitingCode, "discord_502");
  assert.equal(deferred.recoveryRetryAt, 70_000);
  assert.equal(deferred.added, 800);
  assert.deepEqual(deferred.communityResults, order.communityResults);
  assert.deepEqual(original.publicInviteChecks, [order.serverInvite]);

  const reloaded = activationFixture(deferred, options);
  for (let poll = 0; poll < 11; poll += 1) {
    reloaded.advance();
    assert.equal(await reloaded.activate(deferred), deferred);
  }
  assert.deepEqual(reloaded.checkedInvites, []);
  assert.deepEqual(reloaded.publicInviteChecks, []);
  reloaded.advance();
  const next = await reloaded.activate(deferred);
  assert.deepEqual(reloaded.publicInviteChecks, [order.serverInvite]);
  assert.equal(next.recoveryRetryAt, 130_000);
});

test("legacy invite failures are paused without a lookup and stale activation cannot overwrite a concurrent cancellation", async () => {
  const legacy = { ...waitingInviteOrder, waitingCode: invalidInvite.code };
  const blocked = activationFixture(legacy);
  assert.equal((await blocked.activate(legacy)).status, "PAUSED");
  assert.deepEqual(blocked.checkedInvites, []);

  const order = { ...waitingInviteOrder, joinMethod: "experimental_join" };
  const cancelled = { ...order, status: "CANCELLED" };
  const stale = activationFixture(order, { guildAccess: [{ accessible: false, status: 404 }] });
  stale.setStored(cancelled);
  assert.equal(await stale.activate(order), cancelled);
  assert.deepEqual(stale.saved, []);
});

function replacementFixture({ verified = { guildId }, botToken = "bot", publicVerification = { guildId }, activeLease = false } = {}) {
  const before = { ...waitingInviteOrder, status: "PAUSED", waitingCode: invalidInvite.code, details: invalidInviteDetails,
    activeDelay: 5, nextMemberAt: "old", pausedAt: "old", supportStartedAt: "original", added: 1,
    communityResults: [{ state: "joined" }, { state: "joining", retryAttempt: 4 }, { state: "pending_join" }] };
  let current = before;
  let committed = false;
  const calls = [];
  const client = { async query(sql, args) {
    calls.push(sql);
    if (sql.includes("FOR UPDATE")) return { rows: [{ payload: current }] };
    if (sql.includes("FROM community_order_worker_leases")) return { rowCount: activeLease ? 1 : 0 };
    if (sql.startsWith("UPDATE")) current = JSON.parse(args[1]);
    if (sql === "COMMIT") committed = true;
    return { rows: [] };
  }, release() { calls.push("release"); } };
  const scope = {
    pool: { query: async () => ({ rows: [{ payload: current }] }), connect: async () => client },
    isDiscordGuildId: value => /^\d{17,20}$/.test(value), extractDiscordInviteCode: inviteCode,
    getCommunityOAuthConfig: async () => ({ botToken }), communityInviteReplacementAttempts: new Set(),
    async resolveDiscordInviteWithBot(invite, token) {
      calls.push(["bot", invite, token]);
      if (typeof verified === "function") return verified(() => current = { ...current, status: "CANCELLED", waitingCode: null });
      if (verified instanceof Error) throw verified;
      return token ? verified : null;
    },
    async resolveDiscordInvite(invite, options) {
      calls.push(["public", invite, options.requireCurrent]);
      return publicVerification;
    },
    async activateWaitingCommunityOrder(order) {
      assert.ok(committed, "No delivery work before the invite is durable");
      assert.equal(calls.at(-1), "release", "Release the transaction before activating delivery");
      calls.push("activate");
      return { ...order, status: "PROCESS", waitingCode: null };
    },
    sanitizePublicCommunityOrder: order => ({ ...order, sanitized: true }),
    setTimeout: () => ({ unref() {} })
  };
  const route = vm.runInNewContext(`(${code("replaceCommunityOrderInvite")})`, scope);
  async function run(invite = "https://discord.gg/new-invite", path = "/api/community/orders/invite-resume/invite") {
    const req = { params: { uniqid: before.uniqid }, body: { invite }, path };
    const res = { statusCode: 200, status(value) { this.statusCode = value; return this; }, set() { return this; },
      json(value) { this.body = value; return this; } };
    await route(req, res, error => { throw error; });
    return res;
  }
  return { before, calls, run, get stored() { return current; } };
}

test("a freshly verified same-guild replacement preserves delivery, attempts and support dates before resuming", async () => {
  for (const publicMonitor of [false, true]) {
    const f = replacementFixture(publicMonitor ? { botToken: "" } : {});
    const res = await f.run(undefined, publicMonitor ? "/api/public/orders/invite-resume/community-invite" : undefined);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.status, "PROCESS");
    assert.equal(res.body.waitingCode, null);
    assert.equal(res.body.sanitized, publicMonitor || undefined);
    assert.equal(f.stored.serverId, guildId);
    assert.equal(f.stored.serverInvite, "https://discord.gg/new-invite");
    assert.equal(f.stored.activationVerifiedInvite, f.stored.serverInvite);
    assert.equal(f.stored.waitingCode, "invite_replaced");
    assert.equal(f.stored.added, f.before.added);
    assert.equal(f.stored.supportStartedAt, f.before.supportStartedAt);
    assert.equal(f.stored.pausedAt, undefined);
    assert.equal(f.stored.communityResults[0].state, "joined");
    assert.equal(f.stored.communityResults[1].state, "queued");
    assert.equal(f.stored.communityResults[1].retryAttempt, 4);
    assert.equal(f.stored.communityResults[2].state, "pending_join");
    assert.deepEqual(f.calls.filter(call => Array.isArray(call) && call[0] === "public"),
      publicMonitor ? [["public", "https://discord.gg/new-invite", true]] : []);
    assert.ok(f.calls.includes("activate"));
  }
});

test("replacement refuses the same code, another guild, an active lease and a concurrent order change", async () => {
  const same = replacementFixture();
  assert.equal((await same.run("https://discord.com/invite/customer-invite")).statusCode, 400);
  assert.deepEqual(same.calls, []);

  const other = replacementFixture({ verified: { guildId: stockId } });
  assert.equal((await other.run()).statusCode, 400);
  assert.equal(other.stored, other.before);

  const stale = replacementFixture({ verified: cancel => { cancel(); return { guildId }; } });
  assert.equal((await stale.run()).statusCode, 409);
  assert.equal(stale.stored.status, "CANCELLED");
  assert.ok(!stale.calls.includes("activate"));

  const stopping = replacementFixture({ activeLease: true });
  assert.equal((await stopping.run()).statusCode, 409);
  assert.equal(stopping.stored, stopping.before);
  assert.ok(!stopping.calls.includes("activate"));
});

test("bot 404 and 429 leave the order stopped without trying a second Discord scope", async () => {
  for (const verificationError of [invalidInvite, Object.assign(new Error("Retry later"), { statusCode: 429 })]) {
    const f = replacementFixture({ verified: verificationError });
    await assert.rejects(f.run(), error => error === verificationError);
    assert.equal(f.stored, f.before);
    assert.deepEqual(f.calls, [["bot", "https://discord.gg/new-invite", "bot"]]);
  }
});

test("ordinary resume and pending approvals cannot bypass a missing invite pause", async () => {
  const paused = { ...waitingInviteOrder, status: "PAUSED", waitingCode: invalidInvite.code,
    communityResults: [{ discordUserId: userId, state: "failed", details: "No pending Apply-to-Join request yet" }] };
  const queries = [];
  const scope = {
    pool: { connect: async () => ({ query: async statement => { queries.push(statement); return { rows: [{ payload: paused }] }; }, release() {} }) },
    communityInvalidInviteDetails: invalidInviteDetails, getCommunityOAuthConfig: () => assert.fail("Discord checks must stay paused"),
    activateWaitingCommunityOrder: () => assert.fail("Delivery must stay paused")
  };
  const resume = vm.runInNewContext(`(${code("resumeCommunityOrder")})`, scope);
  const reconcile = vm.runInNewContext(`(${code("reconcileCommunityPendingJoinResults")})`, scope);
  const res = { status(value) { this.statusCode = value; return this; }, json(value) { this.body = value; return this; } };
  await resume({ path: "/api/public/orders/invite-resume/resume", params: { uniqid: paused.uniqid } }, res, error => { throw error; });
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.message, invalidInviteDetails);
  assert.deepEqual(queries, ["BEGIN", "SELECT payload FROM tracked_orders WHERE uniqid = $1 FOR UPDATE", "ROLLBACK"]);
  assert.equal(await reconcile(paused), paused);
});
