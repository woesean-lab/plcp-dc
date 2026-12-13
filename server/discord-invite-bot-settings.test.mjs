import test from "node:test";
import assert from "node:assert/strict";
import { createInviteVerificationBotSettings, registerInviteVerificationBotSettings } from "./discord-invite-bot-settings.mjs";

const defaultId = "111111111111111111";
const poolId = "222222222222222222";
const otherPoolId = "333333333333333333";
const defaultConfig = { clientId: defaultId, botToken: "default-token", clientSecret: "default-secret", guildId: "444444444444444444" };
const settingKey = "discord_invite_verification_bot";

function fixture(stored = null, cooldowns) {
  const settings = new Map([["community_oauth_config", "default-credentials"], [settingKey, stored]]);
  const rows = [
    { client_id: defaultId, name: "Current default" },
    { client_id: poolId, name: "One", enabled: false },
    { client_id: otherPoolId, name: "Two", enabled: true }
  ];
  const credentials = new Map([[poolId, { clientId: poolId, botToken: "pool-token", clientSecret: "pool-secret" }],
    [otherPoolId, { clientId: otherPoolId, botToken: "other-token" }]]);
  const reads = [];
  const writes = [];
  const cooldownReads = [];
  let defaultReads = 0;
  let selectionReads = 0;
  let base = defaultConfig;
  let loadCredentials = async clientId => credentials.get(clientId);
  const service = createInviteVerificationBotSettings({
    pool: { query: async (sql, [id, selectedId]) => {
      assert.match(sql, /^SELECT client_id, name FROM community_bot_pool WHERE client_id <> \$1/);
      return { rows: rows.filter(row => row.client_id !== id || row.client_id === selectedId) };
    } },
    load: async key => { selectionReads++; return settings.get(key); },
    save: async (key, value) => { writes.push(key); settings.set(key, value); },
    getDefaultConfig: async () => { defaultReads++; return base; },
    loadPoolBot: async clientId => { reads.push(clientId); return loadCredentials(clientId); },
    readAuthenticatedCooldown: cooldowns && (async token => { cooldownReads.push(token); return cooldowns.get(token); })
  });
  return { service, settings, rows, credentials, reads, writes, cooldownReads,
    get defaultReads() { return defaultReads; }, get selectionReads() { return selectionReads; }, setDefault: value => { base = value; },
    setCredentialLoader: loader => { loadCredentials = loader; } };
}

test("unsaved selection follows the current default; listing exposes only pool IDs and names", async () => {
  const f = fixture();
  assert.equal(await f.service.resolve(), defaultConfig);
  assert.deepEqual(await f.service.read(), { botClientId: null, bots: [
    { clientId: poolId, name: "One" }, { clientId: otherPoolId, name: "Two" }
  ] });
  const replacement = { ...defaultConfig, clientId: otherPoolId, botToken: "replacement-token" };
  f.setDefault(replacement);
  assert.equal(await f.service.resolve(), replacement);
  assert.deepEqual((await f.service.read()).bots, [
    { clientId: defaultId, name: "Current default" }, { clientId: poolId, name: "One" }
  ]);
  assert.deepEqual(f.reads, []);
  assert.deepEqual(f.writes, []);
});

test("pool selection stores only its ID and loads fresh credentials without changing delivery flags", async () => {
  const f = fixture();
  const saved = await f.service.update({ botClientId: poolId });
  assert.equal(saved.botClientId, poolId);
  assert.deepEqual(saved.bots[0], { clientId: poolId, name: "One" });
  assert.deepEqual(JSON.parse(f.settings.get(settingKey)), { botClientId: poolId });
  assert.equal(f.settings.get("community_oauth_config"), "default-credentials");
  assert.equal(f.rows[1].enabled, false);
  assert.deepEqual(await f.service.resolve(defaultConfig), { clientId: poolId, botToken: "pool-token" });
  f.credentials.set(poolId, { clientId: poolId, botToken: "rotated-token" });
  assert.equal((await f.service.resolve()).botToken, "rotated-token");
  assert.deepEqual(f.writes, [settingKey]);
});

test("unknown, malformed, or mismatched selections cannot replace the saved choice", async () => {
  const f = fixture(JSON.stringify({ botClientId: otherPoolId }));
  f.rows.shift();
  for (const input of [null, {}, { botClientId: 123 }, { botClientId: "invalid" }]) {
    await assert.rejects(f.service.update(input), { statusCode: 400 });
  }
  for (const input of [defaultId, "555555555555555555"]) {
    await assert.rejects(f.service.update({ botClientId: input }), { statusCode: 409 });
  }
  f.credentials.set(poolId, { clientId: otherPoolId, botToken: "mismatched-token" });
  await assert.rejects(f.service.update({ botClientId: poolId }), { statusCode: 409 });
  assert.equal((await f.service.resolve()).clientId, otherPoolId);
  assert.deepEqual(f.writes, []);
});

test("deleted or corrupt selection stays visible and requires an explicit reset", async () => {
  const f = fixture(JSON.stringify({ botClientId: poolId }));
  f.rows.splice(1, 1);
  f.credentials.delete(poolId);
  assert.equal((await f.service.read()).botClientId, poolId);
  await assert.rejects(f.service.resolve(), { statusCode: 409 });
  f.settings.set(settingKey, JSON.stringify({ botClientId: "unexpected-private-value" }));
  assert.equal((await f.service.read()).botClientId, "unavailable");
  await assert.rejects(f.service.resolve(), { statusCode: 409 });
  assert.equal((await f.service.update({ botClientId: null })).botClientId, null);
  assert.equal(await f.service.resolve(), defaultConfig);
});

test("a saved pool bot stays selectable when it also becomes the default bot", async () => {
  const f = fixture();
  await f.service.update({ botClientId: poolId });
  f.setDefault({ ...defaultConfig, clientId: poolId });
  assert.equal((await f.service.read()).botClientId, poolId);
  assert.ok((await f.service.read()).bots.some(bot => bot.clientId === poolId));
  assert.deepEqual(await f.service.resolve(), { clientId: poolId, botToken: "pool-token" });
  const cleared = await f.service.update({ botClientId: null });
  assert.ok(!cleared.bots.some(bot => bot.clientId === poolId));
  assert.equal((await f.service.resolve()).botToken, defaultConfig.botToken);
});

test("lookup keeps its selected identity if another request saves a different bot", async () => {
  const f = fixture(JSON.stringify({ botClientId: poolId }));
  let startedLookup;
  const started = new Promise(resolve => { startedLookup = resolve; });
  let finishLookup;
  f.setCredentialLoader(clientId => {
    if (clientId !== poolId) return Promise.resolve(f.credentials.get(clientId));
    return new Promise(resolve => { finishLookup = resolve; startedLookup(); });
  });
  const running = f.service.resolve(defaultConfig);
  await started;
  await f.service.update({ botClientId: otherPoolId });
  finishLookup(f.credentials.get(poolId));
  assert.deepEqual(await running, { clientId: poolId, botToken: "pool-token" });
  assert.equal((await f.service.resolve()).clientId, otherPoolId);
});

test("diagnostics read separate active cooldowns for the effective bots without exposing credentials", async () => {
  const defaultCooldown = { retryAt: "2026-12-13T17:38:31.967Z", scope: "user" };
  const verificationCooldown = { retryAt: "2026-12-13T18:00:00.000Z", scope: "shared" };
  const f = fixture(JSON.stringify({ botClientId: poolId }), new Map([
    ["default-token", defaultCooldown], ["pool-token", verificationCooldown]
  ]));
  assert.deepEqual(await f.service.diagnostics(), {
    defaultBot: { clientId: defaultId, cooldown: defaultCooldown },
    verificationBot: { clientId: poolId, cooldown: verificationCooldown }
  });
  assert.deepEqual(f.cooldownReads, ["default-token", "pool-token"]);
  assert.deepEqual(f.reads, [poolId]);
  assert.equal(f.selectionReads, 1);
  assert.equal(f.defaultReads, 1);
  assert.deepEqual(f.writes, []);
});

test("diagnostics use one read for a shared credential and tolerate an unconfigured default", async () => {
  const cooldown = { retryAt: "2026-12-13T17:38:31.967Z", scope: null };
  const f = fixture(null, new Map([["default-token", cooldown]]));
  const expected = { clientId: defaultId, cooldown };
  assert.deepEqual(await f.service.diagnostics(), { defaultBot: expected, verificationBot: expected });
  assert.deepEqual(f.cooldownReads, ["default-token"]);
  f.setDefault(null);
  assert.deepEqual(await f.service.diagnostics(), {
    defaultBot: { clientId: null, cooldown: null },
    verificationBot: { clientId: null, cooldown: null }
  });
  assert.deepEqual(f.cooldownReads, ["default-token"]);
  assert.equal(f.defaultReads, 2);
  assert.equal(f.selectionReads, 2);
});

test("diagnostics reject an unavailable explicit verifier", async () => {
  const f = fixture(JSON.stringify({ botClientId: poolId }), new Map());
  f.credentials.delete(poolId);
  await assert.rejects(f.service.diagnostics(), { statusCode: 409 });
  assert.deepEqual(f.cooldownReads, []);
  assert.deepEqual(f.writes, []);
});

test("settings routes require an admin session and return uncached public data", async () => {
  const f = fixture();
  const routes = [];
  const auth = () => {};
  registerInviteVerificationBotSettings({ get: (...args) => routes.push(args), put: (...args) => routes.push(args) }, auth, f.service);
  assert.deepEqual(routes.map(([path, handler]) => [path, handler]), [
    ["/api/settings/invite-verification-bot", auth],
    ["/api/settings/invite-verification-bot", auth],
    ["/api/settings/invite-verification-bot/diagnostics", auth]
  ]);
  const res = { set(name, value) { this[name] = value; }, json(body) { this.body = body; } };
  await routes[1][2]({ body: { botClientId: poolId } }, res, error => { throw error; });
  assert.equal(res["Cache-Control"], "no-store");
  assert.equal(res.body.botClientId, poolId);
  assert.ok(!JSON.stringify(res.body).includes("pool-token"));
  assert.ok(!JSON.stringify(res.body).includes("pool-secret"));
  await routes[2][2]({}, res, error => { throw error; });
  assert.equal(res["Cache-Control"], "no-store");
  assert.deepEqual(res.body, {
    defaultBot: { clientId: defaultId, cooldown: null }, verificationBot: { clientId: poolId, cooldown: null }
  });
  assert.deepEqual(f.writes, [settingKey]);
});
