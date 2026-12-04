import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createOrderBotService } from "./community-order-bot.mjs";
import { describeBotSyncRoute } from "./community-sync-route.mjs";

const ast = ts.createSourceFile("index.mjs", fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const code = name => ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(ast);
const user = "123456789012345678", app = "234567890123456789";
const proxy = "socks5://private-user:private-pass@account-proxy.example:1080";
const encrypt = value => Buffer.from(value).toString("base64");
const decrypt = value => Buffer.from(value, "base64").toString();

function fixture({ savedProxy = proxy, assignedProxy, failProxy = false, responses = [], wrongIdentity = false } = {}) {
  const events = [], grants = [], routes = [];
  const member = { discord_user_id: user, encrypted_account_token: encrypt("account-token"),
    encrypted_auth_proxy: savedProxy ? encrypt(savedProxy) : null,
    encrypted_refresh_token: encrypt("old-refresh"), access_token_expires_at: new Date(0).toISOString() };
  const settings = { clientId: app, guildId: "stock", poolBotId: app, gatewayBeforeAuth: false,
    onSyncRoute: async route => { events.push("route"); routes.push(describeBotSyncRoute(route, user)); } };
  const scope = {
    URLSearchParams, AbortSignal, Date, setTimeout: task => task(),
    discordApiBase: "https://discord.invalid/api/v10", communityOAuthRefreshJobs: new Map(), communityOAuthRefreshEarlyMs: 48 * 3600000,
    encryptCredential: encrypt, decryptCredential: decrypt, isDiscordGuildId: value => /^\d{17,20}$/.test(value),
    normalizeDiscordOnlinerProxyUrl: value => /^(http|socks5):\/\//.test(value || "") ? value : "",
    getDiscordOnlinerConfig: async () => ({ accounts: assignedProxy ? [{ botToken: "account-token", proxyUrl: assignedProxy }] : [] }),
    selectDiscordOnlinerProxy: () => assert.fail("Never choose an unrelated pool proxy"),
    fetch: async () => { events.push("direct"); return { ok: true, status: 200, json: async () => tokenPayload() }; },
    requestDiscord: async () => assert.fail("Identity must use the saved proxy"),
    requestDiscordThroughProxy: async (path, selected, options) => {
      events.push(path);
      assert.equal(selected, savedProxy || assignedProxy);
      if (failProxy) throw Error("Connection failed: " + proxy);
      if (path === "oauth2/token") {
        assert.equal(options.body.get("refresh_token"), "old-refresh");
        return responses.shift() || { response: { ok: true, status: 200 }, payload: tokenPayload() };
      }
      assert.equal(path, "oauth2/@me");
      return { response: { ok: true, status: 200 }, payload: { user: { id: wrongIdentity ? "wrong" : user }, application: { id: app }, scopes: ["identify", "guilds.join"] } };
    },
    pool: { query: async (sql, args) => {
      if (sql.startsWith("SELECT encrypted_auth_proxy")) {
        assert.deepEqual(Array.from(args), [user, "stock"]);
        return { rows: [member] };
      }
      if (sql.startsWith("SELECT discord_user_id")) return { rows: [member] };
      if (sql.startsWith("SELECT encrypted_value")) return { rows: [{ encrypted_value: encrypt(JSON.stringify({ clientId: app, refreshToken: "old-refresh", expiresAt: new Date(0).toISOString() })) }] };
      if (sql.includes("UPDATE community_oauth_joins") || sql.startsWith("INSERT INTO community_bot_pool_credentials")) {
        grants.push({ sql, args }); return { rows: [] };
      }
      throw Error("Unexpected SQL: " + sql);
    } }
  };
  vm.runInNewContext(["loadCommunityAccountAuthProxy", "exchangeCommunityOAuthRefreshToken", "refreshStoredCommunityOAuthCredential", "authorizeStockMemberForBot", "synchronizeStockMemberForBot"].map(code).join("\n") +
    ";this.refresh=exchangeCommunityOAuthRefreshToken;this.resolve=loadCommunityAccountAuthProxy;this.sync=synchronizeStockMemberForBot;", scope);
  scope.orderBotService = createOrderBotService({ pool: scope.pool, encrypt, decrypt,
    refresh: scope.refresh, authorize: () => assert.fail("A usable refresh never needs fresh authorization"),
    requestIdentity: (accessToken, oauth) => scope.requestDiscordThroughProxy("oauth2/@me", oauth.authorizationProxy, { headers: { Authorization: `Bearer ${accessToken}` } }) });
  return { scope, settings, member, events, grants, routes };
}

function tokenPayload() { return { access_token: "a".repeat(30), refresh_token: "r".repeat(30), expires_in: 604800 }; }

test("default and pool Sync refresh and verify through the offline account's saved proxy, including reduced member selections", async () => {
  for (const isDefault of [true, false]) {
    const f = fixture();
    // Simulates reopening after restart; callers need not select the proxy column.
    await f.scope.sync({ ...f.settings, isDefault }, { discord_user_id: user });
    assert.deepEqual(f.events, ["route", "oauth2/token", "oauth2/@me"]);
    assert.equal(f.routes[0].mode, "refresh"); assert.equal(f.routes[0].transport, "proxy");
    assert.equal(f.routes[0].endpoint, "account-proxy.example:1080");
    assert.doesNotMatch(JSON.stringify(f.routes), /private-user|private-pass|old-refresh/);
    assert.equal(f.grants.length, 1);
    if (!isDefault) {
      const stored = JSON.parse(decrypt(f.grants[0].args[2]));
      assert.equal(stored.refreshToken, tokenPayload().refresh_token);
      assert.equal(stored.authorizationProxy, undefined, "proxy secrets stay in their encrypted stock field");
    }
  }
});

test("a saved offline proxy takes precedence over current Onliner or pool routes", async () => {
  const f = fixture({ assignedProxy: "http://different-proxy:8080" });
  assert.equal(await f.scope.resolve(f.settings, { discord_user_id: user }), proxy);
});

test("old accounts retain their current assigned proxy, while old offline accounts have no recoverable proxy", async () => {
  const assigned = fixture({ savedProxy: null, assignedProxy: proxy });
  await assigned.scope.refresh(assigned.settings, "old-refresh", { discord_user_id: user });
  assert.deepEqual(assigned.events, ["route", "oauth2/token"]);
  const offline = fixture({ savedProxy: null });
  await offline.scope.refresh(offline.settings, "old-refresh", { discord_user_id: user });
  assert.deepEqual(offline.events, ["route", "direct"]);
  assert.equal(offline.routes[0].transport, "server");
});

test("proxy connection failure never retries directly, authorizes elsewhere or persists a grant", async () => {
  for (const isDefault of [true, false]) {
    const f = fixture({ failProxy: true });
    await assert.rejects(f.scope.sync({ ...f.settings, isDefault }, f.member), error => {
      assert.equal(error.oauthRefreshTransient, true);
      assert.equal(error.syncStage, "oauth_refresh");
      assert.match(error.cause.message, /Connection failed/);
      assert.doesNotMatch(error.message, /private-user|private-pass/);
      return true;
    });
    assert.deepEqual(f.events, ["route", "oauth2/token"]);
    assert.equal(f.grants.length, 0);
  }
});

test("a rate limited or unavailable refresh preserves exact HTTP and safe diagnostic facts", async () => {
  for (const status of [429, 502, 503]) {
    const response = () => ({ response: { ok: false, status }, payload: { error: "temporarily_unavailable", retry_after: 17 } });
    const f = fixture({ responses: [response(), response()] });
    await assert.rejects(f.scope.refresh(f.settings, "old-refresh", f.member), error => {
      assert.equal(error.syncStage, "oauth_refresh");
      assert.equal(error.syncHttpStatus, status);
      assert.equal(error.statusCode, status);
      assert.equal(error.syncDiscordCode, "temporarily_unavailable");
      assert.equal(error.syncRetryAfterSeconds, 17);
      return true;
    });
  }
});

test("OAuth refresh carries proxy CONNECT origin through to pause diagnostics", async () => {
  const f = fixture({ responses: [{ response: { ok: false, status: 502, syncErrorSource: "proxy_connect", syncProxyTunnelStatus: 502 }, payload: {} }] });
  await assert.rejects(f.scope.refresh(f.settings, "old-refresh", f.member), error => {
    assert.equal(error.syncErrorSource, "proxy_connect");
    assert.equal(error.syncProxyTunnelStatus, 502);
    return true;
  });
});

test("an existing Sync job cannot refresh a proxy-less account through the server", async () => {
  const f = fixture({ savedProxy: null });
  await assert.rejects(f.scope.sync(f.settings, f.member), /no proxy.*sync window/);
  assert.deepEqual(f.events, ["route"]);
  assert.equal(f.routes[0].mode, "unavailable"); assert.equal(f.routes[0].transport, "none");
  assert.equal(f.grants.length, 0);
});

test("default Sync keeps the selected stock account's proxy when another guild has the latest grant", async () => {
  const f = fixture();
  const query = f.scope.pool.query;
  f.scope.pool.query = async (sql, args) => sql.startsWith("SELECT discord_user_id")
    ? { rows: [{ ...f.member, encrypted_auth_proxy: encrypt("http://other-guild-proxy:8080") }] } : query(sql, args);
  await f.scope.sync({ ...f.settings, isDefault: true }, f.member);
  assert.deepEqual(f.events, ["route", "oauth2/token", "oauth2/@me"]);
});

test("rate-limited refresh retries keep the same saved proxy", async () => {
  const f = fixture({ responses: [{ response: { ok: false, status: 429 }, payload: { retry_after: 1 } }] });
  const grant = await f.scope.refresh(f.settings, "old-refresh", f.member);
  assert.equal(grant.authorizationProxy, proxy);
  assert.deepEqual(f.events, ["route", "oauth2/token", "oauth2/token"]);
});

test("invalid saved proxy and mismatched refreshed identities cannot persist a grant", async () => {
  const invalid = fixture({ savedProxy: "invalid" });
  await assert.rejects(invalid.scope.refresh(invalid.settings, "old-refresh", invalid.member), /saved OAuth proxy is invalid/);
  assert.equal(invalid.events.length, 0);
  for (const isDefault of [true, false]) {
    const f = fixture({ wrongIdentity: true });
    await assert.rejects(f.scope.sync({ ...f.settings, isDefault }, f.member));
    assert.equal(f.grants.length, 0);
  }
});

test("fresh authorization after an invalid refresh keeps the saved offline proxy without a Gateway session", async () => {
  const f = fixture({ responses: [{ response: { ok: false, status: 400 }, payload: { error: "invalid_grant" } }] });
  f.scope.authorizeCommunityStockAccount = async options => {
    assert.equal(options.proxyUrl, proxy); assert.equal(options.gatewayBeforeAuth, false);
    return { discordUserId: user, oauth: { accessToken: "new-access", refreshToken: "new-refresh", expiresAt: new Date(Date.now() + 604800000) }, oauthIdentity: {} };
  };
  f.scope.runWithHumanizerGatewaySession = () => assert.fail("Sync never connects a Gateway");
  f.scope.getConnectedCommunityAuthorizationGatewayUser = () => assert.fail("Sync never looks up a Gateway");
  f.scope.exchangeCommunityOAuthAuthorizationCode = () => {};
  await f.scope.sync({ ...f.settings, isDefault: true }, f.member);
  assert.equal(f.routes[1].mode, "authorization");
  assert.equal(f.routes[1].endpoint, f.routes[0].endpoint);
  assert.equal(f.grants.length, 1);
});

const runtime = new URL("../output/category-transfer-test/node_modules/@electric-sql/pglite/dist/index.js", import.meta.url);
test("database migration and account upserts preserve encrypted proxy routes when stock is copied", { skip: !fs.existsSync(runtime) }, async () => {
  const { PGlite } = await import(runtime.href);
  const db = new PGlite();
  const queries = [];
  function visit(node) {
    if (ts.isNoSubstitutionTemplateLiteral(node) || ts.isStringLiteral(node)) queries.push(node.text);
    ts.forEachChild(node, visit);
  }
  visit(ast);
  try {
    const create = queries.find(sql => sql.includes("CREATE TABLE IF NOT EXISTS community_oauth_joins ("));
    // Simulate the pre-change schema, then run the production migration twice.
    await db.exec(create.replace("encrypted_auth_proxy TEXT,", ""));
    const migrate = queries.find(sql => sql.startsWith("ALTER TABLE community_oauth_joins ADD COLUMN IF NOT EXISTS encrypted_auth_proxy"));
    await db.exec(migrate); await db.exec(migrate);
    await db.exec("ALTER TABLE community_oauth_joins ADD COLUMN reserved_order_id TEXT, ADD COLUMN sort_position BIGINT; CREATE TABLE community_stock_category_tombstones (id TEXT)");
    const insert = queries.find(sql => sql.includes("INSERT INTO community_oauth_joins") && sql.includes("$13") && sql.includes("encrypted_auth_proxy = EXCLUDED.encrypted_auth_proxy"));
    const args = [user, "stock", "member", null, null, encrypt("account"), encrypt("refresh"), encrypt("access"), new Date(), "offline", "authorized", 1024, encrypt(proxy)];
    await db.query(insert, args);
    const updated = encrypt("http://updated-proxy.example:8080");
    await db.query(insert, [...args.slice(0, 12), updated]);
    assert.equal((await db.query("SELECT encrypted_auth_proxy FROM community_oauth_joins")).rows[0].encrypted_auth_proxy, updated);
    const context = { copyCommunityStockCategories: async () => {} };
    vm.runInNewContext(code("copyCommunityStockForGuild") + ";this.copy=copyCommunityStockForGuild;", context);
    await context.copy(db, "stock", "target");
    await context.copy(db, "stock", "target");
    const rows = (await db.query("SELECT encrypted_auth_proxy FROM community_oauth_joins ORDER BY guild_id")).rows;
    assert.equal(rows.length, 2);
    assert.ok(rows.every(row => row.encrypted_auth_proxy === updated));
  } finally { await db.close(); }
});
