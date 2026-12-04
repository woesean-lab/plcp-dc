import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createCommunityAccountProxies } from "./community-account-proxies.mjs";
import { createBotSync, BOT_SYNC_STORAGE_SQL } from "./community-bot-sync.mjs";
import { BOT_POOL_STORAGE_SQL } from "./community-bot-pool.mjs";
import { BOT_AUTHORIZATION_STORAGE_SQL } from "./community-bot-authorizations.mjs";

const runtime = new URL("../output/category-transfer-test/node_modules/@electric-sql/pglite/dist/index.js", import.meta.url);
const options = { skip: !fs.existsSync(runtime) };
const user = index => String(123456789012345678n + BigInt(index));
const bot = "234567890123456789", guild = "stock";
const proxy = "socks5://private-user:private-password@proxy.example:1080";
const encrypt = value => Buffer.from(value).toString("base64"), decrypt = value => Buffer.from(value, "base64").toString();
const normalizeProxy = value => /^(?:http|socks5):\/\//.test(value || "") ? value : "";

async function fixture(run) {
  const { PGlite } = await import(runtime.href);
  const db = new PGlite();
  await db.exec(`CREATE TABLE community_stock_categories(guild_id TEXT,id TEXT,name TEXT);
    CREATE TABLE community_oauth_joins(guild_id TEXT,stock_type TEXT,discord_user_id TEXT,sort_position INT,
      encrypted_account_token TEXT,encrypted_access_token TEXT,encrypted_refresh_token TEXT,access_token_expires_at TIMESTAMPTZ,encrypted_auth_proxy TEXT,
      PRIMARY KEY(guild_id,discord_user_id));`);
  await db.exec(BOT_POOL_STORAGE_SQL); await db.exec(BOT_SYNC_STORAGE_SQL); await db.exec(BOT_AUTHORIZATION_STORAGE_SQL);
  await db.query("INSERT INTO community_stock_categories VALUES ($1,'offline','Offline'),($1,'online','Online')", [guild]);
  await db.query("INSERT INTO community_bot_pool(client_id,name,encrypted_value) VALUES ($1,'Bot','encrypted')", [bot]);
  const pool = { query: (sql, args) => db.query(sql, args), connect: async () => ({ query: (sql, args) => db.query(sql, args), release() {} }) };
  const accountProxies = createCommunityAccountProxies({ pool, encrypt, decrypt, normalizeProxy,
    getOnlinerConfig: async settings => { assert.equal(settings.hydrateMedia, false); return { accounts: [{ botToken: "raw-2", proxyUrl: "http://assigned.example:8080" }] }; } });
  const calls = [];
  const api = createBotSync({ pool, accountProxies, decrypt, getConfig: async () => ({ configured: true, clientId: "345678901234567890", guildId: guild }),
    loadBot: async () => ({ clientId: bot }), synchronize: async (_config, member) => calls.push(member.discord_user_id) });
  const add = (index, category = "offline", authProxy = null) => db.query(`INSERT INTO community_oauth_joins
    VALUES ($1,$2,$3,$4,$5,NULL,NULL,NULL,$6)`, [guild, category, user(index), index, encrypt(`raw-${index}`), authProxy ? encrypt(authProxy) : null]);
  try { await run({ db, api, accountProxies, add, calls }); }
  finally { await db.close(); }
}

test("Sync warns only for pending accounts without saved or assigned proxies and accepts proxies without re-adding stock", options, () => fixture(async ({ db, api, add, calls }) => {
  await add(0); await add(1, "offline", proxy); await add(2); await add(3); await add(4, "online");
  await db.query("INSERT INTO community_bot_pool_credentials VALUES ($1,$2,$3)", [bot, user(3), encrypt(JSON.stringify({ clientId: bot, accessToken: "valid", expiresAt: new Date(Date.now() + 604800000).toISOString() }))]);
  const summary = await api.preview(bot, "offline");
  assert.equal(summary.pending, 3); assert.equal(summary.upToDate, 1);
  assert.equal(summary.missingProxyCount, 1); assert.deepEqual(summary.missingProxyIds, [user(0)]);
  await assert.rejects(api.start(bot, { categoryId: "offline" }), /1 account has no proxy/);
  assert.equal((await db.query("SELECT * FROM community_bot_sync_jobs")).rows.length, 0);
  assert.equal(calls.length, 0);
  const before = (await db.query("SELECT * FROM community_oauth_joins WHERE discord_user_id=$1", [user(0)])).rows[0];
  const saved = await api.saveProxies(bot, { categoryId: "offline", proxies: [{ userId: user(0), proxyUrl: proxy }] });
  assert.equal(saved.missingProxyCount, 0); assert.deepEqual(saved.missingProxyIds, []);
  assert.doesNotMatch(JSON.stringify(saved), /private-|proxy.example|encrypted_/);
  const after = (await db.query("SELECT * FROM community_oauth_joins WHERE discord_user_id=$1", [user(0)])).rows[0];
  assert.equal(decrypt(after.encrypted_auth_proxy), proxy);
  assert.deepEqual({ ...after, encrypted_auth_proxy: null }, before, "tokens, account count and metadata remain intact");
  assert.equal(calls.length, 0, "saving proxies never starts OAuth work");
  const job = await api.start(bot, { categoryId: "offline" });
  assert.equal(job.total, 3);
  for (let i = 0; i < 3; i++) await api.tick();
  assert.deepEqual(calls, [user(0), user(1), user(2)]);
}));

test("invalid, duplicate, already-configured and out-of-scope proxy updates write nothing", options, () => fixture(async ({ db, api, add }) => {
  await add(0); await add(1, "online"); await add(2); await add(3, "offline", proxy);
  const before = (await db.query("SELECT * FROM community_oauth_joins ORDER BY discord_user_id")).rows;
  for (const proxies of [
    [{ userId: user(0), proxyUrl: proxy }, { userId: user(1), proxyUrl: proxy }],
    [{ userId: user(0), proxyUrl: proxy }, { userId: user(0), proxyUrl: proxy }],
    [{ userId: user(0), proxyUrl: proxy }, { userId: user(9), proxyUrl: proxy }],
    [{ userId: user(2), proxyUrl: proxy }], [{ userId: user(3), proxyUrl: proxy }],
    [{ userId: user(0), proxyUrl: "invalid" }], [], Array.from({ length: 251 }, () => ({ userId: user(0), proxyUrl: proxy }))
  ]) {
    await assert.rejects(api.saveProxies(bot, { categoryId: "offline", proxies }));
    assert.deepEqual((await db.query("SELECT * FROM community_oauth_joins ORDER BY discord_user_id")).rows, before);
  }
  await assert.rejects(api.saveProxies(bot, { categoryId: "deleted", proxies: [{ userId: user(0), proxyUrl: proxy }] }), /category/);
}));

test("missing-proxy warnings cap account IDs at one save batch without hiding the total", options, () => fixture(async ({ api, add }) => {
  for (let i = 10; i < 265; i++) await add(i);
  const summary = await api.preview(bot, "offline");
  assert.equal(summary.missingProxyCount, 255); assert.equal(summary.missingProxyIds.length, 250);
  await api.saveProxies(bot, { categoryId: "offline", proxies: summary.missingProxyIds.map(userId => ({ userId, proxyUrl: proxy })) });
  const next = await api.preview(bot, "offline");
  assert.equal(next.missingProxyCount, 5); assert.equal(next.missingProxyIds.length, 5);
}));
