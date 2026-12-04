import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { parseDirectJoinConcurrency } from "../shared/community-direct-concurrency.mjs";

const source = fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
const ast = ts.createSourceFile("index.mjs", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const code = name => ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(ast);
const guildId = "123456789012345678";
const stockId = "234567890123456789";
const clientId = "345678901234567890";
const userId = "456789012345678901";

function fixture({ waiting = false, paused = false, stockCount = 1, defaultUseForNewOrders = false } = {}) {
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
    console, Date, parseDirectJoinConcurrency, pool: { query, connect: async () => client },
    getCommunityOAuthConfig: async () => ({ configured: true, guildId: stockId, clientId: "shared" }),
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
      calls.push({ sql: "RESOLVE", options });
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

test("Directly creates 1–5 threads with zero delay, while bot-based methods reject the thread option", async () => {
  for (const workers of [undefined, 1, 4, 5]) {
    const f = fixture(); delete f.req.body.newBot;
    f.req.body.joinMethod = "directly"; f.req.body.directJoinConcurrency = workers;
    f.req.body.delay = "ignored for Directly";
    await f.run(); assert.equal(f.res.statusCode, 200);
    const order = f.calls.find(call => call.sql === "PROCESS").order;
    assert.equal(order.directJoinConcurrency, workers ?? 1); assert.equal(order.delay, 0); assert.equal(order.speedProfile, "custom");
    assert.equal(f.res.body.directJoinConcurrency, workers ?? 1);
  }
  for (const [joinMethod, directJoinConcurrency] of [["directly", 6], ["directly", 1.5], ["create_invite", 4], ["experimental_join", 4]]) {
    const f = fixture(); delete f.req.body.newBot;
    Object.assign(f.req.body, { joinMethod, directJoinConcurrency });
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
