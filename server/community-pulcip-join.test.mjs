import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createCommunityPulcipJoin, COMMUNITY_PULCIP_JOIN_STORAGE_SQL } from "./community-pulcip-join.mjs";
import { discordFailureDetails } from "./discord-join-diagnostics.mjs";
import { communityDirectProvider, parseCommunityDirectProvider } from "../shared/community-direct-providers.mjs";

const runtime = new URL("../output/category-transfer-test/node_modules/@electric-sql/pglite/dist/index.js", import.meta.url);
const source = fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
const ast = ts.createSourceFile("index.mjs", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const code = name => ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(ast);
const user = "234567890123456789", guild = "345678901234567890";
const account = { id: user, token: "private-account-token", proxyUrl: "http://private-user:private-password@proxy.example:80", onlinerAccountId: "onliner-id" };
const ok = payload => ({ response: { ok: true, status: 200 }, payload });
const missing = { response: { ok: false, status: 404 }, payload: { code: 10007 } };

test("new Directly defaults to Pulcip, old saved orders stay with Salta and unknown inputs are rejected", () => {
  assert.equal(parseCommunityDirectProvider(undefined), "pulcip");
  assert.equal(communityDirectProvider({}), "salta7");
  for (const provider of ["pulcip", "salta7"]) assert.equal(parseCommunityDirectProvider(provider), provider);
  for (const provider of [null, "dcord", "", [], {}]) assert.equal(parseCommunityDirectProvider(provider), null);
});

test("Pulcip uses real Onliner session, private assigned route and durable verification without paid-provider calls", { skip: !fs.existsSync(runtime) }, async t => {
  const { PGlite } = await import(runtime.href);
  const db = new PGlite();
  await db.exec(COMMUNITY_PULCIP_JOIN_STORAGE_SQL);
  await db.exec("CREATE TABLE tracked_orders (uniqid TEXT PRIMARY KEY,payload JSONB)");
  const pool = { query: async (...args) => { const result = await db.query(...args); return { ...result, rowCount: result.affectedRows ?? result.rows.length }; } };
  async function fixture(options = {}) {
    await db.exec("TRUNCATE tracked_orders, community_pulcip_join_tasks");
    const order = { uniqid: "order", provider: "community", status: "PROCESS", joinMethod: "directly", directJoinProvider: "pulcip", serverId: guild,
      communityResults: [{ discordUserId: user, state: "joining" }] };
    const saveOrder = () => db.query("INSERT INTO tracked_orders VALUES ($1,$2::jsonb) ON CONFLICT (uniqid) DO UPDATE SET payload=$2::jsonb", [order.uniqid, JSON.stringify(order)]);
    await saveOrder();
    const calls = [], gatewayCalls = [];
    let accepted = false;
    const dependencies = {
      pool, failureDetails: discordFailureDetails,
      loadAccount: async () => ({ ...account }),
      withGatewaySession: async (selected, task) => {
        gatewayCalls.push(selected);
        return task({ id: options.gatewayId || user }, { sessionId: options.sessionId ?? "real-ready-session", isActive: () => options.connected !== false });
      },
      send: async (...args) => {
        calls.push(args);
        const [path, proxy, token, method] = args;
        assert.equal(proxy, account.proxyUrl); assert.equal(token, account.token);
        if (options.send) return options.send(...args);
        if (path === "users/@me") return ok({ id: options.restId || user });
        if (method === "POST") {
          accepted = true;
          if (options.pauseAfterPost) { order.status = "PAUSED"; await saveOrder(); }
          if (options.lostReply) throw new Error(account.proxyUrl + " " + account.token);
          if (options.reject) return { response: { ok: false, status: options.reject }, payload: options.rejection || { message: "Rejected", code: 50001 } };
          return ok({ guild: { id: guild } });
        }
        return options.alreadyMember || options.confirmed || (accepted && !options.awaitingApproval)
          ? ok({ user: { id: user }, pending: options.pending === true }) : missing;
      }
    };
    const input = { orderId: "order", guildId: guild, invite: "invite-code", member: { discord_user_id: user, encrypted_account_token: "encrypted" } };
    return { options, order, saveOrder, calls, gatewayCalls, input, dependencies,
      makeJoin: () => createCommunityPulcipJoin(dependencies), posts: () => calls.filter(call => call[3] === "POST") };
  }
  try {
    await t.test("real active Onliner runtime is reused and its READY session is the only join payload", async () => {
      const f = await fixture();
      class Socket { static OPEN = 1; constructor() { assert.fail("Do not open another Gateway when a matching Onliner session is connected"); } }
      const live = { state: "connected", socket: { readyState: 1 }, bot: { id: user }, sessionId: "existing-onliner-session", authorizationRouteKey: "matching-route" };
      const gateway = vm.runInNewContext(`(${code("runWithHumanizerGatewaySession")})`, {
        WebSocket: Socket, discordOnlinerRuntimes: new Map([[account.onlinerAccountId, live]]), onlinerAuthorizationRouteKey: () => "matching-route"
      });
      f.dependencies.withGatewaySession = gateway;
      const result = await f.makeJoin()(f.input);
      assert.deepEqual(result, { alreadyMember: false, pendingScreening: false, provider: "pulcip" });
      assert.deepEqual(f.posts()[0], ["invites/invite-code", account.proxyUrl, account.token, "POST", { session_id: "existing-onliner-session" }]);
      assert.equal(live.state, "connected"); assert.equal(f.posts().length, 1);
      await f.makeJoin()(f.input); assert.equal(f.posts().length, 1);
      const tasks = (await db.query("SELECT * FROM community_pulcip_join_tasks")).rows;
      for (const secret of [account.token, account.proxyUrl, "existing-onliner-session"]) assert.ok(!JSON.stringify(tasks).includes(secret));
      assert.ok(f.calls.every(call => !/salta|task\/create|premium|boost|oauth|requests/.test(call[0])));
    });
    await t.test("session/identity failures cannot send an invite and expose no proxy credentials", async () => {
      for (const options of [{ sessionId: "" }, { gatewayId: "wrong" }, { restId: "wrong" }, { connected: false }]) {
        const f = await fixture(options);
        await assert.rejects(f.makeJoin()(f.input), error => !error.message.includes(account.token) && !error.message.includes(account.proxyUrl));
        assert.equal(f.posts().length, 0);
      }
    });
    await t.test("malformed or foreign membership responses cannot establish delivery", async () => {
      for (const payload of [{}, { user: { id: "different-account" } }]) {
        const f = await fixture({ send: async path => path === "users/@me" ? ok({ id: user }) : ok(payload) });
        await assert.rejects(f.makeJoin()(f.input)); assert.equal(f.posts().length, 0);
      }
      let accepted = false;
      const f = await fixture({ send: async (path, _proxy, _token, method) => {
        if (path === "users/@me") return ok({ id: user });
        if (method === "POST") { accepted = true; return ok({ guild: { id: guild } }); }
        return accepted ? ok({}) : missing;
      } });
      await assert.rejects(f.makeJoin()(f.input), error => error.directJoinDeferred);
      assert.equal(f.posts().length, 1);
    });
    await t.test("already-member and rules-screening results retain their distinct meaning", async () => {
      const existing = await fixture({ alreadyMember: true });
      assert.equal((await existing.makeJoin()(existing.input)).alreadyMember, true); assert.equal(existing.posts().length, 0);
      const pending = await fixture({ pending: true });
      const result = await pending.makeJoin()(pending.input);
      assert.equal(result.alreadyMember, false); assert.equal(result.pendingScreening, true);
      assert.equal(pending.posts().length, 1);
    });
    await t.test("a lost join response is verified after restart with GET only, and is counted as this order's delivery", async () => {
      const f = await fixture({ lostReply: true });
      await assert.rejects(f.makeJoin()(f.input), error => error.directJoinWaitingCode === "pulcip_join_pending" && !error.message.includes(account.proxyUrl));
      f.options.confirmed = true;
      assert.equal((await f.makeJoin()(f.input)).alreadyMember, false);
      assert.equal(f.posts().length, 1);
    });
    await t.test("an approval-pending result does not count as success or repeat the invite/application", async () => {
      const f = await fixture({ awaitingApproval: true });
      await assert.rejects(f.makeJoin()(f.input), error => error.directJoinDeferred);
      await assert.rejects(f.makeJoin()(f.input), error => error.directJoinDeferred);
      assert.equal(f.posts().length, 1); assert.ok(f.calls.every(call => !call[0].includes("requests/@me")));
      f.options.confirmed = true;
      assert.equal((await f.makeJoin()(f.input)).alreadyMember, false);
    });
    await t.test("confirmed CAPTCHA/account rejection settles without bypass or provider fallback; explicit retry gets a new attempt", async () => {
      const f = await fixture({ reject: 400, rejection: { captcha_key: ["captcha-required"], captcha_sitekey: "private-sitekey" } });
      await assert.rejects(f.makeJoin()(f.input), /captcha|verification/i);
      await assert.rejects(f.makeJoin()(f.input), /captcha|verification/i);
      assert.equal(f.posts().length, 1);
      // Reset the mock's apparent membership; the rejected request did not join.
      f.options.send = async path => path === "users/@me" ? ok({ id: user }) : missing;
      const stored = (await db.query("SELECT result FROM community_pulcip_join_tasks")).rows[0].result;
      assert.ok(!JSON.stringify(stored).includes("private-sitekey"));
      f.order.communityResults[0].retryAttempt = 1; await f.saveOrder();
      await assert.rejects(f.makeJoin()(f.input));
      const attempts = (await db.query("SELECT attempt FROM community_pulcip_join_tasks ORDER BY attempt")).rows;
      assert.deepEqual(attempts.map(item => item.attempt), ["0:0", "0:1"]);
    });
    await t.test("pause after accepted write retains intent and resumes by verification", async () => {
      const f = await fixture({ pauseAfterPost: true });
      await assert.rejects(f.makeJoin()(f.input), error => error.directJoinDeferred);
      assert.equal(f.posts().length, 1);
      f.order.status = "PROCESS"; await f.saveOrder(); f.options.confirmed = true;
      assert.equal((await f.makeJoin()(f.input)).alreadyMember, false); assert.equal(f.posts().length, 1);
    });
    await t.test("paused/cancelled/stale provider work never reaches Gateway or REST", async () => {
      const f = await fixture();
      for (const status of ["PAUSED", "CANCELLED"]) {
        f.order.status = status; await f.saveOrder();
        await assert.rejects(f.makeJoin()(f.input), error => error.directJoinDeferred);
      }
      f.order.status = "PROCESS"; f.order.directJoinProvider = "salta7"; await f.saveOrder();
      await assert.rejects(f.makeJoin()(f.input), error => error.directJoinDeferred);
      assert.equal(f.calls.length, 0); assert.equal(f.gatewayCalls.length, 0);
    });
    await t.test("parallel workers issue only one invite POST", async () => {
      let reached, release;
      const entered = new Promise(resolve => { reached = resolve; });
      const gate = new Promise(resolve => { release = resolve; });
      const f = await fixture({ send: async (path, _proxy, _token, method) => {
        if (path === "users/@me") return ok({ id: user });
        if (method === "POST") { reached(); await gate; return ok({ guild: { id: guild } }); }
        return missing;
      } });
      const first = f.makeJoin()(f.input); await entered;
      await assert.rejects(f.makeJoin()(f.input), error => error.directJoinDeferred);
      release(); await assert.rejects(first, error => error.directJoinDeferred);
      assert.equal(f.posts().length, 1);
    });
  } finally { await db.close(); }
});

test("Pulcip account loading keeps the assigned Onliner proxy/id and rejects missing routes before any join", async () => {
  let accounts = [{ id: "assigned-id", discordUserId: user, botToken: "saved-token", proxyUrl: "assigned-proxy" }];
  const load = vm.runInNewContext(`(${code("loadCommunityPulcipAccount")})`, {
    decryptCredential: value => value, extractSalta7AccountToken: value => value,
    getDiscordOnlinerConfig: async () => ({ accounts }), normalizeDiscordOnlinerProxyUrl: value => value || null
  });
  const member = { discord_user_id: user, encrypted_account_token: "saved-token" };
  const result = await load(member);
  assert.equal(result.id, user); assert.equal(result.token, "saved-token");
  assert.equal(result.proxyUrl, "assigned-proxy"); assert.equal(result.onlinerAccountId, "assigned-id");
  accounts = [];
  await assert.rejects(load(member), /assigned Onliner proxy/);
});
