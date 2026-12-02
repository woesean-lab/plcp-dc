import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { BOT_POOL_STORAGE_SQL, createCommunityBotPool, loadBotDeliveryMetrics, registerCommunityBotPool } from "./community-bot-pool.mjs";
import { createOrderBotService } from "./community-order-bot.mjs";

const pgRuntime = new URL("../output/category-transfer-test/node_modules/@electric-sql/pglite/dist/index.js", import.meta.url);
const options = { skip: !fs.existsSync(pgRuntime) };
const sharedId = "111111111111111111";
const a = "222222222222222222", b = "333333333333333333", guild = "444444444444444444", user = "555555555555555555";
const encrypt = value => Buffer.from(value).toString("base64");
const decrypt = value => Buffer.from(value, "base64").toString();

async function automaticStock(db, count = 3) {
  await db.exec(`CREATE TABLE community_oauth_joins (discord_user_id TEXT,guild_id TEXT,stock_type TEXT,status TEXT,
    encrypted_account_token TEXT,encrypted_access_token TEXT,access_token_expires_at TIMESTAMPTZ)`);
  for (let index = 0; index < count; index++) await db.query("INSERT INTO community_oauth_joins VALUES ($1,$2,'offline','authorized','raw','shared-access',NOW()+INTERVAL '7 days')", [String(BigInt(user) + BigInt(index)), guild]);
}
async function syncStock(db, botIds) {
  const members = (await db.query("SELECT discord_user_id FROM community_oauth_joins")).rows;
  for (const clientId of botIds) for (const member of members) await db.query("INSERT INTO community_bot_pool_credentials VALUES ($1,$2,$3)",
    [clientId, member.discord_user_id, encrypt(JSON.stringify({ clientId, accessToken: "synced-access", refreshToken: "synced-refresh", expiresAt: new Date(Date.now() + 7 * 86400000).toISOString() }))]);
}
const autoArgs = (orderId, amount = 1) => ({ orderId, amount, base: { configured: true, clientId: sharedId, guildId: guild, botToken: "default-secret", clientSecret: "shared-secret" }, stockAllocations: [{ categoryId: "offline", amount }], redirectUri: "https://example.com/callback" });

test("pool directory loads each bot's server count, preserves failures and caches requests per credential", async t => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const ids = [a, b, "666666666666666666"];
  const credentials = ids.map(clientId => encrypt(JSON.stringify({ clientId, botToken: `token-${clientId}`, clientSecret: "private-secret" })));
  const calls = [];
  const service = createCommunityBotPool({ encrypt, decrypt,
    pool: { query: async sql => ({ rows: sql.includes("FROM community_bot_pool_credentials") ? [] : ids.map((clientId, index) => ({
      client_id: clientId, name: `Bot ${index}`, enabled: index !== 1, encrypted_value: credentials[index]
    })) }) },
    getBotIdentity: async config => ({ verified: config.clientId === b }),
    getBotGuildCount: async config => {
      calls.push(config.botToken);
      if (config.clientId === ids[2]) throw new Error("Discord unavailable: private-secret");
      return { count: config.clientId === a ? 0 : 5000, exact: config.clientId === a, botToken: config.botToken };
    }
  });
  const [first, concurrent] = await Promise.all([service.list(), service.list()]);
  assert.deepEqual(first, concurrent);
  assert.equal(calls.length, 3, "concurrent directory reads share requests for all bots, including disabled bots");
  assert.deepEqual(first.map(bot => [bot.activeGuildCount, bot.activeGuildCountExact, bot.serverLimit]), [[0, true, 100], [5000, false, null], [null, false, 100]]);
  assert.ok(!JSON.stringify(first).includes("token-"));
  assert.ok(!JSON.stringify(first).includes("private-secret"));
  await service.list();
  assert.equal(calls.length, 3, "successful and failed counts are briefly cached");
  credentials[0] = encrypt(JSON.stringify({ clientId: a, botToken: "replacement-token" }));
  await service.list();
  assert.equal(calls.length, 4, "credential replacement invalidates only that bot's count");
  now += 30_001;
  await service.list();
  assert.equal(calls.length, 7, "expired counts are fetched again");
});

test("pool server count never uses credentials belonging to a different bot", async () => {
  let called = false;
  const service = createCommunityBotPool({ encrypt, decrypt,
    pool: { query: async sql => ({ rows: sql.includes("FROM community_bot_pool_credentials") ? [] : [
      { client_id: a, name: "Mismatched bot", encrypted_value: encrypt(JSON.stringify({ clientId: b, botToken: "other-token" })) }
    ] }) },
    getBotGuildCount: async () => { called = true; return { count: 100, exact: true }; }
  });
  const [bot] = await service.list();
  assert.equal(bot.activeGuildCount, null);
  assert.equal(bot.activeGuildCountExact, false);
  assert.equal(called, false);
});

test("existing pool bots load cached Discord avatars without changing credentials or exposing them", async () => {
  let calls = 0;
  let credential = encrypt(JSON.stringify({ clientId: a, botToken: "token-one", clientSecret: "private-secret" }));
  const queries = [];
  const service = createCommunityBotPool({ encrypt, decrypt,
    pool: { query: async sql => {
      queries.push(sql);
      return { rows: sql.includes("FROM community_bot_pool_credentials") ? [] : [
        { client_id: a, name: "Custom label", enabled: true, encrypted_value: credential, active_orders: 2, pending_members: 90 }
      ] };
    } },
    getBotIdentity: async config => {
      calls++;
      assert.equal(config.clientId, a);
      if (config.botToken === "token-two") throw new Error("Discord unavailable");
      return { name: "Discord name", avatarUrl: "https://cdn.discordapp.com/avatars/example.png", botToken: config.botToken };
    }
  });
  const [first, concurrent] = await Promise.all([service.list(), service.list()]);
  assert.equal(calls, 1, "concurrent reads share the identity request");
  assert.equal(first[0].name, "Custom label");
  assert.equal(first[0].avatarUrl, "https://cdn.discordapp.com/avatars/example.png");
  assert.equal(first[0].activeOrders, 2);
  assert.deepEqual(first, concurrent);
  assert.equal(first[0].authorizedAccounts, 0);
  assert.ok(!JSON.stringify(first).includes("private-secret"));
  assert.ok(!JSON.stringify(first).includes("token-one"));
  await service.list();
  assert.equal(calls, 1);
  credential = encrypt(JSON.stringify({ clientId: a, botToken: "token-two", clientSecret: "private-secret" }));
  const unavailable = await service.list();
  assert.equal(calls, 2, "changed credentials invalidate the cached identity");
  assert.equal(unavailable[0].avatarUrl, null);
  assert.equal(unavailable[0].name, "Custom label");
  assert.equal(unavailable[0].enabled, true);
  await service.list();
  assert.equal(calls, 2, "failed identity reads are cached to avoid repeated requests");
  assert.ok(queries.every(sql => sql.trim().startsWith("SELECT")), "viewing profiles never rewrites settings or credentials");
});

test("unreadable pool credentials still produce a usable row without a Discord request", async () => {
  let called = false;
  const service = createCommunityBotPool({ encrypt, decrypt,
    pool: { query: async sql => ({ rows: sql.includes("FROM community_bot_pool_credentials") ? [] : [
      { client_id: a, name: "Existing bot", enabled: false, encrypted_value: "unreadable" }
    ] }) },
    getBotIdentity: async () => { called = true; return {}; }
  });
  const bots = await service.list();
  assert.equal(bots[0].name, "Existing bot");
  assert.equal(bots[0].avatarUrl, null);
  assert.equal(bots[0].enabled, false);
  assert.equal(called, false);
});

async function fixture(run) {
  const { PGlite } = await import(pgRuntime.href);
  const db = new PGlite();
  await db.exec("CREATE TABLE tracked_orders (uniqid TEXT PRIMARY KEY, payload JSONB NOT NULL); CREATE TABLE app_settings (setting_key TEXT PRIMARY KEY, encrypted_value TEXT, updated_at TIMESTAMPTZ);");
  await db.exec(BOT_POOL_STORAGE_SQL);
  const queries = [];
  const query = async (sql, args) => { queries.push(sql); const result = await db.query(sql, args); return { ...result, rowCount: result.affectedRows ?? result.rows.length }; };
  const pool = { query, connect: async () => ({ query, release() {} }) };
  const verify = async input => ({ clientId: input.botToken, botName: `Bot ${input.botToken}`, clientSecret: input.clientSecret, botToken: input.botToken });
  const service = createCommunityBotPool({ pool, encrypt, decrypt, verify, getSharedConfig: async () => ({ clientId: sharedId, guildId: guild }) });
  const add = id => service.save({ botToken: id, clientSecret: `secret-${id}`, name: id === a ? "Bot A" : "Bot B" });
  const write = order => db.query("INSERT INTO tracked_orders (uniqid,payload) VALUES ($1,$2::jsonb)", [order.uniqid, JSON.stringify({ provider: "community", serverId: guild, ...order })]);
  const acquire = (id, amount = 100) => service.acquire({ orderId: id, amount, base: { clientId: sharedId, guildId: guild }, redirectUri: "https://example.com/api/community/oauth/callback" });
  try { await run({ db, pool, service, add, write, acquire, queries }); } finally { await db.close(); }
}

test("pool credentials are encrypted, lists contain no secrets and duplicate apps are rejected", options, () => fixture(async ({ service, add, db }) => {
  const bots = await add(a);
  assert.equal(bots[0].clientId, a);
  assert.equal(bots[0].name, "Bot A");
  assert.equal(bots[0].hasBotToken, true);
  assert.ok(!JSON.stringify(bots).includes(`secret-${a}`));
  assert.ok(!("encrypted_value" in bots[0]) && !("botToken" in bots[0]));
  const stored = (await db.query("SELECT encrypted_value FROM community_bot_pool")).rows[0].encrypted_value;
  assert.ok(!stored.includes(`secret-${a}`));
  assert.equal(JSON.parse(decrypt(stored)).clientSecret, `secret-${a}`);
  await assert.rejects(add(a), error => error.statusCode === 409);
  await service.save({ name: "Renamed" }, a);
  assert.equal((await service.list())[0].name, "Renamed");
  assert.equal((await service.load(a)).clientSecret, `secret-${a}`);
  await assert.rejects(service.save({ botToken: b, clientSecret: "wrong-app" }, a), /same Discord application/);
}));

test("delivery metrics isolate each bot, include partial/completed deliveries and preserve legacy default history", options, () => fixture(async ({ service, add, write, pool }) => {
  await add(a); await add(b);
  await write({ uniqid: "a-finished", botApplicationId: a, status: "COMPLETED", amount: 500, added: 500 });
  await write({ uniqid: "a-running", botApplicationId: a, status: "PROCESS", amount: 100, added: 35 });
  await write({ uniqid: "a-stopped", botApplicationId: a, status: "STOPPED", amount: 50, added: 10 });
  await write({ uniqid: "b-finished", botApplicationId: b, status: "COMPLETED", amount: 200, added: 200 });
  await write({ uniqid: "shared-finished", botApplicationId: sharedId, status: "COMPLETED", amount: 30, added: 30 });
  await write({ uniqid: "shared-old", status: "COMPLETED", amount: 20, added: 20 });
  await write({ uniqid: "legacy-custom", customBot: true, status: "COMPLETED", amount: 800, added: 800 });
  await write({ uniqid: "direct", botApplicationId: sharedId, joinMethod: "directly", status: "COMPLETED", amount: 900, added: 900 });
  const bots = await service.list();
  const first = bots.find(bot => bot.clientId === a);
  assert.equal(first.deliveredMembers, 545);
  assert.equal(first.totalOrders, 3);
  assert.equal(first.activeOrders, 1);
  assert.equal(first.pendingMembers, 65);
  assert.equal(bots.find(bot => bot.clientId === b).deliveredMembers, 200);
  assert.deepEqual(await loadBotDeliveryMetrics(pool, a), { deliveredMembers: 545, totalOrders: 3, activeOrders: 1, pendingMembers: 65, processOrders: 1, processMembers: 65 });
  assert.deepEqual(await loadBotDeliveryMetrics(pool, sharedId, { includeLegacy: true }), { deliveredMembers: 50, totalOrders: 2, activeOrders: 0, pendingMembers: 0, processOrders: 0, processMembers: 0 });
}));

test("PROCESS metrics exclude every paused/waiting/terminal status and transferred slots", options, () => fixture(async ({ service, add, write, pool }) => {
  await add(a);
  const inactive = ['NEW', 'WAITING', 'RECOVERING', 'PAUSED', 'INVITES PAUSED', 'COMPLETED', 'PARTIAL', 'ERROR', 'CANCELLED', 'STOPPED'];
  for (const status of inactive) await write({ uniqid: `inactive-${status}`, botApplicationId: a, status, amount: 1000, added: 10 });
  await write({ uniqid: 'running', botApplicationId: a, status: 'process', amount: 100, added: 35 });
  await write({ uniqid: 'transferred', botApplicationId: a, status: 'PROCESS', amount: 250, added: 200, remainingTransfer: { amount: 50 } });
  await write({ uniqid: 'over-completed', botApplicationId: a, status: 'PROCESS', amount: 10, added: 20 });
  await write({ uniqid: 'legacy-paused', status: 'PAUSED', amount: 10000, added: 0 });
  const value = await loadBotDeliveryMetrics(pool, a);
  assert.equal(value.processOrders, 3); assert.equal(value.processMembers, 65);
  assert.equal(value.totalOrders, inactive.length + 3);
  assert.equal(value.deliveredMembers, inactive.length * 10 + 255);
  const listed = (await service.list()).find(bot => bot.clientId === a);
  assert.equal(listed.processOrders, 3); assert.equal(listed.processMembers, 65);
  assert.ok(listed.pendingMembers > listed.processMembers, 'outstanding totals are separate from PROCESS load');
  const legacy = await loadBotDeliveryMetrics(pool, sharedId, { includeLegacy: true });
  assert.equal(legacy.activeOrders, 1); assert.equal(legacy.processOrders, 0); assert.equal(legacy.processMembers, 0);
}));

test("many paused orders do not outweigh a running order, in pool-only and default-inclusive assignment", options, () => fixture(async ({ db, service, add, write }) => {
  await automaticStock(db); await add(a); await add(b); await syncStock(db, [a, b]);
  const stopped = ['PAUSED', 'INVITES PAUSED', 'WAITING', 'RECOVERING', 'NEW'];
  for (let index = 0; index < 20; index++) await write({ uniqid: `stopped-${index}`, botApplicationId: a, status: stopped[index % stopped.length], amount: 5000, added: 0 });
  await write({ uniqid: 'running-b', botApplicationId: b, status: 'PROCESS', amount: 100, added: 90 });
  await write({ uniqid: 'running-default', status: 'PROCESS', amount: 1000, added: 0 });
  for (const includeDefault of [false, true]) {
    const id = `paused-does-not-count-${includeDefault}`;
    assert.equal((await service.acquire({ ...autoArgs(id), includeDefault })).poolBotId, a);
    await service.release(id);
  }
  await db.query("UPDATE tracked_orders SET payload=jsonb_set(payload,'{status}','\"PROCESS\"') WHERE uniqid='stopped-0'");
  assert.equal((await service.acquire(autoArgs('after-resume'))).poolBotId, b, 'resumed PROCESS work contributes immediately');
}));

test("equal PROCESS load uses PROCESS order count then oldest assignment, regardless of historical totals", options, () => fixture(async ({ db, service, add, write }) => {
  await automaticStock(db); await add(a); await add(b); await syncStock(db, [a, b]);
  await write({ uniqid: 'a-running', botApplicationId: a, status: 'PROCESS', amount: 50, added: 0 });
  await write({ uniqid: 'b-running', botApplicationId: b, status: 'PROCESS', amount: 50, added: 0 });
  await write({ uniqid: 'default-running', status: 'PROCESS', amount: 1000, added: 0 });
  for (let index = 0; index < 20; index++) await write({ uniqid: `a-history-${index}`, botApplicationId: a, status: 'COMPLETED', amount: 100, added: 100 });
  for (const includeDefault of [false, true]) {
    await db.query("UPDATE community_bot_pool SET last_assigned_at=CASE WHEN client_id=$1 THEN '2020-01-01'::timestamptz ELSE '2025-01-01'::timestamptz END", [a]);
    const id = `history-ignored-${includeDefault}`;
    assert.equal((await service.acquire({ ...autoArgs(id), includeDefault })).poolBotId, a, 'older assignment wins despite more completed orders');
    await service.release(id);
  }
  await db.query("UPDATE tracked_orders SET payload=jsonb_set(payload,'{amount}','25') WHERE uniqid='a-running'");
  await write({ uniqid: 'a-running-two', botApplicationId: a, status: 'PROCESS', amount: 25, added: 0 });
  await db.query("UPDATE community_bot_pool SET last_assigned_at=CASE WHEN client_id=$1 THEN '2020-01-01'::timestamptz ELSE '2025-01-01'::timestamptz END", [a]);
  for (const includeDefault of [false, true]) {
    const id = `fewer-process-orders-${includeDefault}`;
    assert.equal((await service.acquire({ ...autoArgs(id), includeDefault })).poolBotId, b, 'one PROCESS order wins over two, even with a newer assignment');
    await service.release(id);
  }
}));

test("default bot assignment time persists across workers and prevents it winning every idle tie", options, () => fixture(async ({ db, pool, service, add }) => {
  await automaticStock(db); await add(a); await syncStock(db, [a]);
  await db.query("UPDATE community_bot_pool SET last_assigned_at='2020-01-01'");
  const savedConfig = encrypt(JSON.stringify({ clientId: sharedId, botToken: 'keep-default-token' }));
  await db.query("INSERT INTO app_settings VALUES ('community_oauth_config',$1,NOW())", [savedConfig]);
  const first = await service.acquire({ ...autoArgs('default-idle-first'), includeDefault: true });
  assert.equal(first.isDefault, true);
  await service.release('default-idle-first');
  const assignment = (await db.query("SELECT updated_at,encrypted_value FROM app_settings WHERE setting_key=$1", [`community_bot_last_assigned:${sharedId}`])).rows[0];
  assert.ok(assignment.updated_at);
  assert.equal(JSON.parse(decrypt(assignment.encrypted_value)).clientId, sharedId);
  const otherWorker = createCommunityBotPool({ pool, encrypt, decrypt });
  assert.equal((await otherWorker.acquire({ ...autoArgs('pool-idle-next'), includeDefault: true })).poolBotId, a);
  assert.equal((await db.query("SELECT encrypted_value FROM app_settings WHERE setting_key='community_oauth_config'")).rows[0].encrypted_value, savedConfig);
}));

test("selection uses remaining members before order count, ignores completed work and keeps sticky bindings", options, () => fixture(async ({ service, add, write, acquire }) => {
  await add(a); await add(b);
  await write({ uniqid: "large", botApplicationId: a, status: "PROCESS", amount: 1000, added: 100 });
  await write({ uniqid: "small-one", botApplicationId: b, status: "PROCESS", amount: 50, added: 25 });
  await write({ uniqid: "small-two", botApplicationId: b, status: "WAITING", amount: 50, added: 25 });
  await write({ uniqid: "done", botApplicationId: b, status: "COMPLETED", amount: 5000, added: 5000 });
  const choice = await acquire("new");
  assert.equal(choice.poolBotId, b);
  assert.equal(choice.orderBotId, "new");
  assert.equal(choice.guildId, guild);
  const bots = await service.list();
  assert.equal(bots.find(bot => bot.clientId === b).activeOrders, 2);
  assert.equal(bots.find(bot => bot.clientId === b).pendingMembers, 50);
  await service.setEnabled(b, false);
  assert.equal((await service.load(b)).clientId, b, "disabling affects only future assignments");
  assert.equal((await acquire("later")).poolBotId, a);
}));

test("in-flight reservations distribute orders and failed/expired reservations release capacity", options, () => fixture(async ({ service, add, acquire, db, queries }) => {
  await add(a); await add(b);
  const first = await acquire("one", 500);
  const second = await acquire("two", 500);
  assert.notEqual(first.poolBotId, second.poolBotId);
  assert.ok(queries.some(sql => sql.includes("pg_advisory_xact_lock")));
  await service.release("one");
  assert.equal((await acquire("three", 5)).poolBotId, first.poolBotId);
  await db.query("UPDATE community_bot_pool_reservations SET expires_at = NOW() - INTERVAL '1 second'");
  await acquire("four");
  assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM community_bot_pool_reservations")).rows[0].n, 1);
}));

test("disabled/empty pools never fall back to the shared bot", options, () => fixture(async ({ service, add, acquire, db }) => {
  await assert.rejects(acquire("empty"), error => error.statusCode === 409);
  await add(a); await service.setEnabled(a, false);
  await assert.rejects(acquire("disabled"), error => error.statusCode === 409);
  assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM community_bot_pool_reservations")).rows[0].n, 0);
  await assert.rejects(service.setEnabled(a, "yes"), /enabled/);
}));


test("a pool application reuses its own grant across orders and keeps different applications separate", options, () => fixture(async ({ pool, add, db }) => {
  await add(a); await add(b);
  const authorizations = [];
  const oauth = config => ({ accessToken: `grant-${config.clientId}`, refreshToken: "refresh", expiresAt: new Date(Date.now() + 7 * 86400000).toISOString() });
  const service = createOrderBotService({ pool, encrypt, decrypt,
    request: async (_path, init) => ({ response: { ok: true }, payload: { user: { id: user }, application: { id: init.headers.Authorization.slice("Bearer grant-".length) }, scopes: ["guilds.join"] } }),
    authorize: async config => { authorizations.push(config.poolBotId); return oauth(config); }, refresh: async config => oauth(config)
  });
  const config = (id, orderBotId) => ({ clientId: id, poolBotId: id, orderBotId });
  assert.equal(await service.token(config(a, "one"), { discord_user_id: user }), `grant-${a}`);
  assert.equal(await service.token(config(a, "two"), { discord_user_id: user }), `grant-${a}`);
  assert.equal(await service.token(config(b, "three"), { discord_user_id: user }), `grant-${b}`);
  assert.deepEqual(authorizations, [a,b]);
  assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM community_bot_pool_credentials")).rows[0].n, 2);
}));

test("every bot pool API route requires the admin session", () => {
  const routes = [], auth = () => {};
  const app = Object.fromEntries(["get", "post", "put", "patch"].map(method => [method, (...args) => routes.push(args)]));
  registerCommunityBotPool(app, auth, {});
  assert.equal(routes.length, 4);
  assert.ok(routes.every(route => route[1] === auth));
});

test("automatic assignment can use imported OAuth-only stock but never another application's grants", options, () => fixture(async ({ service,db,add,write }) => {
  await db.exec("CREATE TABLE community_oauth_joins (discord_user_id TEXT,guild_id TEXT,stock_type TEXT,status TEXT,encrypted_account_token TEXT)");
  await add(a); await add(b);
  await write({ uniqid:"busy",botApplicationId:b,status:"PROCESS",amount:100,added:0 });
  await db.query("INSERT INTO community_oauth_joins VALUES ($1,$2,'offline','authorized',NULL)",[user,guild]);
  await db.query("INSERT INTO community_bot_pool_credentials VALUES ($1,$2,$3)",[b,user,encrypt(JSON.stringify({clientId:b,accessToken:"imported",expiresAt:new Date(Date.now()+86400000).toISOString()}))]);
  const args = { orderId:"oauth-order",amount:1,base:{clientId:sharedId,guildId:guild},redirectUri:"https://example.com/callback",stockAllocations:[{categoryId:"offline",amount:1}] };
  assert.deepEqual(await service.grantUserIds(a),[]);
  assert.deepEqual(await service.grantUserIds(b),[user]);
  assert.equal((await service.acquire(args)).poolBotId,b,"eligibility takes priority over a lower-load bot without authorization");
  await assert.rejects(service.acquire({...args,orderId:"experimental",accountTokenOnly:true}),error=>error.statusCode===409);
  await assert.rejects(service.acquire({...args,orderId:"delivered",excludedUserIds:[user]}),error=>error.statusCode===409);
}));

test("separate workers cannot authorize the same pool grant concurrently and expired locks recover", options, () => fixture(async ({ pool, service, add, db }) => {
  await add(a);
  await db.query("INSERT INTO community_bot_pool_credential_leases VALUES ($1,$2,'dead-worker',NOW() - INTERVAL '1 second')", [a,user]);
  let calls = 0;
  const createWorker = () => createOrderBotService({ pool, encrypt, decrypt, withPoolGrantLock: service.withGrantLock,
    request: async () => ({ response: { ok: true }, payload: { user: { id: user }, application: { id: a }, scopes: ["guilds.join"] } }),
    authorize: async () => {
      calls++;
      await new Promise(resolve => setTimeout(resolve, 30));
      return { accessToken: "shared-pool-grant", refreshToken: "shared-pool-refresh", expiresAt: new Date(Date.now() + 7 * 86400000).toISOString() };
    }, refresh: async () => { throw Error("Fresh grant should not refresh"); }
  });
  const first = createWorker(), second = createWorker();
  const config = { poolBotId: a, clientId: a };
  const values = await Promise.all([
    first.token({ ...config, orderBotId: "one" }, { discord_user_id: user }),
    second.token({ ...config, orderBotId: "two" }, { discord_user_id: user })
  ]);
  assert.deepEqual(values, ["shared-pool-grant", "shared-pool-grant"]);
  assert.equal(calls, 1);
  assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM community_bot_pool_credential_leases")).rows[0].n, 0);
}));

test("existing pooled orders load updated credentials without changing application or using shared settings", options, () => fixture(async ({ pool, service, add }) => {
  await add(a);
  const orderBots = createOrderBotService({ pool, encrypt, decrypt, loadPoolConfig: service.load });
  await pool.query("INSERT INTO app_settings (setting_key,encrypted_value) VALUES ($1,$2)", ["community_order_bot:existing", encrypt(JSON.stringify({ clientId: a, poolBotId: a, orderBotId: "existing", botToken: "old-token", stockGuildId: guild }))]);
  const base = { clientId: sharedId, botToken: "shared-token" };
  const order = { uniqid: "existing", customBot: true, botApplicationId: a, serverId: guild };
  await service.setEnabled(a, false);
  const config = await orderBots.load(order, base);
  assert.equal(config.botToken, a);
  assert.equal(config.poolBotId, a);
  assert.equal(config.orderBotId, "existing");
  assert.equal(base.botToken, "shared-token");
}));

test("automatic assignment never falls back to default-only stock when the pool is empty", options, () => fixture(async ({ db, service }) => {
  await automaticStock(db);
  await assert.rejects(service.acquire(autoArgs("default-only")), error => error.statusCode === 409);
  assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM community_bot_pool_reservations")).rows[0].n, 0);
  const rows = [{ discord_user_id: user, has_account_token: true, has_shared_grant: true }];
  assert.equal(await service.availableCount({ clientId: sharedId }, rows), 0);
}));

test("automatic assignment balances enabled pool bots and ignores historical delivered totals", options, () => fixture(async ({ db, service, add, write }) => {
  await automaticStock(db); await add(a); await add(b);
  await syncStock(db, [a, b]);
  await write({ uniqid: "default-legacy", status: "PROCESS", amount: 1000, added: 200 });
  await write({ uniqid: "a-history", botApplicationId: a, status: "COMPLETED", amount: 100000, added: 100000 });
  await write({ uniqid: "a-current", botApplicationId: a, status: "PROCESS", amount: 100, added: 70 });
  await write({ uniqid: "b-current", botApplicationId: b, status: "WAITING", amount: 50, added: 0 });
  assert.equal((await service.acquire(autoArgs("least-pending"))).poolBotId, b, "WAITING work does not contribute to assignment load");
  await service.setEnabled(b, false);
  assert.equal((await service.acquire(autoArgs("disabled-skipped"))).poolBotId, a);
}));

test("raw account tokens and shared default OAuth cannot supply pool eligibility before Sync", options, () => fixture(async ({ db, service, add }) => {
  await automaticStock(db, 1); await add(a);
  await assert.rejects(service.acquire(autoArgs("shared-only")), error => error.statusCode === 409);
  assert.equal(await service.availableCount({ clientId: sharedId }, [{ discord_user_id: user, has_account_token: true, has_shared_grant: true }]), 0);
  await db.query("INSERT INTO community_bot_pool_credentials VALUES ($1,$2,$3)", [a, user, encrypt(JSON.stringify({ clientId: a, accessToken: "pool-grant", expiresAt: new Date(Date.now() + 86400000).toISOString() }))]);
  const selected = await service.acquire(autoArgs("pool-authorized"));
  assert.equal(selected.poolBotId, a); assert.equal(selected.oauthOnly, true);
  await db.exec("DELETE FROM community_bot_pool_credentials");
  await assert.rejects(service.acquire(autoArgs("none-eligible")), error => error.statusCode === 409);
}));

test("in-flight pool assignments participate in load balancing before order commit and expired reservations recover", options, () => fixture(async ({ db, service, add }) => {
  await automaticStock(db); await add(a); await add(b);
  await syncStock(db, [a, b]);
  const first = await service.acquire(autoArgs("first-reserved", 2)); assert.equal(first.poolBotId, a);
  const next = await service.acquire(autoArgs("next-reserved", 2)); assert.equal(next.poolBotId, b);
  await service.release("first-reserved"); assert.equal((await service.acquire(autoArgs("released"))).poolBotId, a);
  await db.exec("UPDATE community_bot_pool_reservations SET expires_at=NOW()-INTERVAL '1 second'");
  await service.acquire(autoArgs("after-expiry"));
  assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM community_bot_pool_reservations")).rows[0].n, 1);
}));

test("one assigned bot must cover every category and respect target-server exclusions", options, () => fixture(async ({ db, service, add }) => {
  await automaticStock(db, 2); await add(a); await add(b);
  const secondUser = String(BigInt(user) + 1n);
  await db.query("UPDATE community_oauth_joins SET stock_type='online' WHERE discord_user_id=$1", [secondUser]);
  await db.exec("UPDATE community_oauth_joins SET encrypted_account_token=NULL,encrypted_access_token=NULL");
  const grant = async (bot, member) => db.query("INSERT INTO community_bot_pool_credentials VALUES ($1,$2,$3)", [bot, member, encrypt(JSON.stringify({ clientId: bot, refreshToken: "refresh" }))]);
  await grant(a, user); await grant(b, secondUser);
  const args = { ...autoArgs("mixed-bots"), amount: 2, stockAllocations: [{ categoryId: "offline", amount: 1 }, { categoryId: "online", amount: 1 }] };
  await assert.rejects(service.acquire(args), error => error.statusCode === 409);
  await grant(b, user);
  assert.equal((await service.acquire({ ...args, orderId: "one-complete-bot" })).poolBotId, b);
  await assert.rejects(service.acquire({ ...args, orderId: "already-delivered", excludedUserIds: [user] }), error => error.statusCode === 409);
}));

test("availability is the largest enabled pool capacity and excludes the shared bot", options, () => fixture(async ({ service, add, db }) => {
  await add(a); await add(b);
  const rows = Array.from({ length: 4 }, (_, index) => ({ discord_user_id: String(BigInt(user) + BigInt(index)), has_account_token: false, has_shared_grant: index < 2 }));
  for (const row of rows.slice(1)) await db.query("INSERT INTO community_bot_pool_credentials VALUES ($1,$2,$3)", [b, row.discord_user_id, encrypt(JSON.stringify({ clientId: b, refreshToken: "refresh" }))]);
  assert.equal(await service.availableCount({ clientId: sharedId }, rows), 3);
  await service.setEnabled(b, false); assert.equal(await service.availableCount({ clientId: sharedId }, rows), 0);
  assert.equal(await service.availableCount({ clientId: sharedId }, rows, true), 0);
}));

test("existing reservation foreign key is migrated without changing bot credentials or existing reservations", options, () => fixture(async ({ db, service, add }) => {
  await add(a); await db.query("INSERT INTO community_bot_pool_reservations VALUES ('existing',$1,100,NOW()+INTERVAL '1 hour')", [a]);
  await db.exec("ALTER TABLE community_bot_pool_reservations ADD CONSTRAINT community_bot_pool_reservations_client_id_fkey FOREIGN KEY(client_id) REFERENCES community_bot_pool(client_id)");
  const before = (await db.query("SELECT encrypted_value FROM community_bot_pool")).rows[0].encrypted_value;
  await db.exec(BOT_POOL_STORAGE_SQL);
  assert.equal((await db.query("SELECT encrypted_value FROM community_bot_pool")).rows[0].encrypted_value, before);
  assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM community_bot_pool_reservations")).rows[0].n, 1);
  await service.release("existing");
}));

test("new pool assignment preserves all active/waiting/default order bindings, saved settings and existing grants", options, () => fixture(async ({ db, service, add, write }) => {
  await automaticStock(db); await add(a); await add(b);
  await syncStock(db, [b]);
  await write({ uniqid: "default-running", automaticBot: true, botApplicationId: sharedId, status: "PROCESS", amount: 500, added: 100 });
  await write({ uniqid: "pool-waiting", customBot: true, poolBotId: a, botApplicationId: a, status: "WAITING", amount: 500, added: 0 });
  await db.query("INSERT INTO app_settings VALUES ('community_oauth_config',$1,NOW())", [encrypt(JSON.stringify({ clientId: sharedId, botToken: "saved-default-token" }))]);
  await db.query("INSERT INTO community_bot_pool_reservations VALUES ('already-started',$1,100,NOW()+INTERVAL '1 hour')", [sharedId]);
  await db.query("INSERT INTO community_bot_pool_credentials VALUES ($1,$2,$3)", [a, user, encrypt(JSON.stringify({ clientId: a, accessToken: "existing-grant" }))]);
  const snapshot = async () => ({
    orders: (await db.query("SELECT * FROM tracked_orders ORDER BY uniqid")).rows,
    settings: (await db.query("SELECT * FROM app_settings ORDER BY setting_key")).rows,
    grants: (await db.query("SELECT * FROM community_bot_pool_credentials ORDER BY client_id,discord_user_id")).rows
  });
  const before = await snapshot();
  assert.equal((await service.acquire(autoArgs("new-order"))).poolBotId, b);
  assert.deepEqual(await snapshot(), before);
  assert.equal((await db.query("SELECT client_id FROM community_bot_pool_reservations WHERE order_id='already-started'")).rows[0].client_id, sharedId);
  assert.equal((await service.load(a)).clientId, a);
}));

test("a low-load unsynced bot is skipped, and insufficient synced OAuth cannot be filled from raw account tokens", options, () => fixture(async ({ db, service, add, write }) => {
  await automaticStock(db, 3); await add(a); await add(b);
  await syncStock(db, [b]);
  await write({ uniqid: "synced-busy", botApplicationId: b, status: "PROCESS", amount: 100, added: 0 });
  const chosen = await service.acquire(autoArgs("oauth-only", 3)); assert.equal(chosen.poolBotId, b);
  await service.release("oauth-only");
  await db.query("DELETE FROM community_bot_pool_credentials WHERE client_id=$1 AND discord_user_id=$2", [b, user]);
  await assert.rejects(service.acquire(autoArgs("needs-one-more", 3)), error => error.statusCode === 409 && /Sync/.test(error.message));
  assert.equal(await service.availableCount({ clientId: sharedId }, (await db.query("SELECT discord_user_id,TRUE AS has_account_token FROM community_oauth_joins")).rows), 2);
}));

test("enabling default participation includes it in the same pending/active load balancing rules", options, () => fixture(async ({ db, service, add, write }) => {
  await automaticStock(db); await add(a); await add(b); await syncStock(db, [a, b]);
  await write({ uniqid: "a-busy", botApplicationId: a, status: "PROCESS", amount: 100, added: 40 });
  await write({ uniqid: "b-busy", botApplicationId: b, status: "PROCESS", amount: 100, added: 20 });
  const first = await service.acquire({ ...autoArgs("default-participates"), includeDefault: true });
  assert.equal(first.isDefault, true);
  await service.release("default-participates");
  await write({ uniqid: "default-busy", status: "PROCESS", amount: 1000, added: 100 });
  assert.equal((await service.acquire({ ...autoArgs("lighter-pool"), includeDefault: true })).poolBotId, a, "the setting does not force selection of the default bot");
  assert.equal((await service.availableCount({ clientId: sharedId }, [{ discord_user_id: user, has_shared_grant: true }], false, true)), 1);
}));

test("turning off new-order participation preserves existing order bindings and eligible grants", options, () => fixture(async ({ db, service, add, write }) => {
  await automaticStock(db); await add(a); await syncStock(db, [a]);
  await write({ uniqid: "already-running", customBot: true, poolBotId: a, botApplicationId: a, status: "PROCESS", amount: 100, added: 10 });
  const before = (await db.query("SELECT * FROM tracked_orders")).rows;
  await service.setEnabled(a, false);
  await assert.rejects(service.acquire(autoArgs("new-blocked")), error => error.statusCode === 409);
  assert.equal((await service.load(a)).clientId, a);
  assert.equal((await service.grantUserIds(a)).length, 3, "existing delivery and replacement keep access to the assigned bot's grants");
  assert.deepEqual((await db.query("SELECT * FROM tracked_orders")).rows, before);
}));

test("participating bots with equal pending members keep the active-order tie breaker", options, () => fixture(async ({ db, service, add, write }) => {
  await automaticStock(db); await add(a); await add(b); await syncStock(db, [a, b]);
  await write({ uniqid: "default-one", status: "PROCESS", amount: 50, added: 0 });
  await write({ uniqid: "pool-a-one", botApplicationId: a, status: "PROCESS", amount: 25, added: 0 });
  await write({ uniqid: "pool-a-two", botApplicationId: a, status: "PROCESS", amount: 25, added: 0 });
  await write({ uniqid: "pool-b-one", botApplicationId: b, status: "PROCESS", amount: 80, added: 0 });
  assert.equal((await service.acquire({ ...autoArgs("equal-pending"), includeDefault: true })).isDefault, true);
  await service.release("equal-pending");
  assert.equal((await service.acquire(autoArgs("default-setting-off"))).poolBotId, a);
}));
