import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createCommunityDirectJoin, COMMUNITY_DIRECT_JOIN_STORAGE_SQL } from "./community-direct-join.mjs";
import { createSalta7Client } from "./salta7.mjs";

const runtime = new URL("../output/category-transfer-test/node_modules/@electric-sql/pglite/dist/index.js", import.meta.url);
const user = "234567890123456789", guild = "345678901234567890";
const token = "A".repeat(24) + ".abcdef." + "B".repeat(30);
const source = fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
const ast = ts.createSourceFile("index.mjs", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const code = name => ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(ast);

test("Salta Directly persists jobs, recovers safely and keeps account failures separate from provider failures", { skip: !fs.existsSync(runtime) }, async t => {
  const { PGlite } = await import(runtime.href);
  const db = new PGlite();
  await db.exec(COMMUNITY_DIRECT_JOIN_STORAGE_SQL);
  await db.exec("CREATE TABLE tracked_orders (uniqid TEXT PRIMARY KEY, payload JSONB)");
  const pool = { query: async (...args) => { const result = await db.query(...args); return { ...result, rowCount: result.affectedRows ?? result.rows.length }; } };
  async function fixture(options = {}) {
    await db.exec("TRUNCATE tracked_orders, community_direct_join_tasks");
    const order = { uniqid: "order", provider: "community", status: "PROCESS", serverId: guild, joinMethod: "directly",
      communityResults: [{ discordUserId: user, state: "joining" }] };
    const saveOrder = () => db.query("INSERT INTO tracked_orders VALUES ($1,$2::jsonb) ON CONFLICT (uniqid) DO UPDATE SET payload=$2::jsonb", [order.uniqid, JSON.stringify(order)]);
    await saveOrder();
    let time = 0;
    const calls = [];
    const client = createSalta7Client({ loadKey: async () => "private-api-key", now: () => time, sleep: async ms => { time += ms; }, pollMs: 1, maxWaitMs: 2,
      fetch: async (url, init) => {
        calls.push({ path: url.pathname, ...init });
        if (options.fetch) return options.fetch(url, init);
        if (url.pathname === "/task/create") return Response.json({ job_id: "salta-job" });
        if (url.pathname === "/task/status") return Response.json({ job_id: "salta-job", total: 1, status: options.running ? "running" : "completed" });
        return Response.json({ job_id: "salta-job", items: [{ line: token, status: options.itemStatus || "joined" }] });
      } });
    const member = { discord_user_id: user, encrypted_account_token: "encrypted" };
    const input = { orderId: order.uniqid, guildId: guild, invite: "invite-code", member };
    const makeJoin = () => createCommunityDirectJoin({ pool, client, decrypt: () => `person@example.com:password:${token}:2FA`, dcordClient: options.dcordClient, loadDcordProxy: options.loadDcordProxy });
    return { order, saveOrder, calls, input, makeJoin, options, join: makeJoin(), posts: () => calls.filter(call => call.method === "POST") };
  }
  try {
    await t.test("uses our bare token with Join, no proxy, quantity, bot or boost fields; saved completion is replayed without another POST", async () => {
      const f = await fixture();
      assert.deepEqual(await f.join(f.input), { alreadyMember: false, pendingScreening: false });
      assert.deepEqual(JSON.parse(f.posts()[0].body), { tool: "join", invite: "invite-code", tokens: [token] });
      assert.deepEqual(await f.makeJoin()(f.input), { alreadyMember: false, pendingScreening: false });
      assert.equal(f.posts().length, 1);
      const tasks = (await db.query("SELECT * FROM community_direct_join_tasks")).rows;
      assert.equal(tasks[0].job_id, "salta-job");
      for (const secret of [token, "password", "person@example.com", "private-api-key"]) assert.ok(!JSON.stringify(tasks).includes(secret));
    });
    await t.test("already_in is not counted as a newly delivered member", async () => {
      const f = await fixture({ itemStatus: "already_in" });
      assert.equal((await f.join(f.input)).alreadyMember, true);
    });
    await t.test("accepted pending tasks resume after a new worker is created using GET only", async () => {
      const f = await fixture({ running: true });
      await assert.rejects(f.join(f.input), error => error.directJoinDeferred);
      f.options.running = false;
      assert.equal((await f.makeJoin()(f.input)).alreadyMember, false);
      assert.equal(f.posts().length, 1);
    });
    await t.test("unconfirmed submissions and an interrupted submission intent never POST twice", async () => {
      const f = await fixture({ fetch: async () => { throw new Error("lost connection"); } });
      await assert.rejects(f.join(f.input), error => error.directJoinDeferred);
      await assert.rejects(f.makeJoin()(f.input), error => error.directJoinDeferred);
      assert.equal(f.posts().length, 1);
      await db.query("UPDATE community_direct_join_tasks SET state='submitting'");
      await assert.rejects(f.makeJoin()(f.input), error => error.directJoinDeferred);
      assert.equal(f.posts().length, 1);
    });
    await t.test("provider key/balance/capacity rejection defers without disabling the account; resume can try after configuration is fixed", async () => {
      for (const status of [401, 403, 429, 503]) {
        const options = { fetch: async () => Response.json({ detail: "Temporarily rejected" }, { status }) };
        const f = await fixture(options);
        await assert.rejects(f.join(f.input), error => error.directJoinDeferred && !error.accountTokenInvalid);
        options.fetch = null;
        assert.equal((await f.makeJoin()(f.input)).alreadyMember, false);
        assert.equal(f.posts().length, 2);
      }
    });
    await t.test("confirmed per-account failures settle, and only an explicit retry creates a fresh attempt", async () => {
      const f = await fixture({ itemStatus: "invalid" });
      await assert.rejects(f.join(f.input), error => error.accountTokenInvalid && !error.directJoinDeferred);
      await assert.rejects(f.makeJoin()(f.input), error => error.accountTokenInvalid);
      assert.equal(f.posts().length, 1);
      f.order.communityResults[0].retryAttempt = 1; await f.saveOrder();
      await assert.rejects(f.makeJoin()(f.input), error => error.accountTokenInvalid);
      assert.equal(f.posts().length, 2);
    });
    await t.test("server restrictions retain the account and permit a fresh task when delivery resumes", async () => {
      const f = await fixture({ itemStatus: "invites_paused" });
      await assert.rejects(f.join(f.input), error => error.directJoinDeferred && error.directJoinWaitingCode === "salta7_join_server_blocked");
      f.options.itemStatus = "joined";
      assert.equal((await f.makeJoin()(f.input)).alreadyMember, false);
      assert.equal(f.posts().length, 2);
    });
    await t.test("a confirmed expired invite cannot resubmit the same task until the invite changes", async () => {
      const f = await fixture({ itemStatus: "invite_expired" });
      await assert.rejects(f.join(f.input), { code: "discord_invite_not_found" });
      await assert.rejects(f.makeJoin()(f.input), { code: "discord_invite_not_found" });
      assert.equal(f.posts().length, 1);
      f.options.itemStatus = "joined";
      assert.equal((await f.makeJoin()({ ...f.input, invite: "new-invite" })).alreadyMember, false);
      assert.equal(f.posts().length, 2);
      assert.equal(JSON.parse(f.posts()[1].body).invite, "new-invite");
    });
    await t.test("paused/cancelled/stale member work cannot submit a new task", async () => {
      const f = await fixture();
      for (const status of ["PAUSED", "CANCELLED"]) {
        f.order.status = status; await f.saveOrder();
        await assert.rejects(f.join(f.input), error => error.directJoinDeferred);
      }
      f.order.status = "PROCESS"; f.order.communityResults[0].state = "joined"; await f.saveOrder();
      await assert.rejects(f.join(f.input), error => error.directJoinDeferred);
      assert.equal(f.calls.length, 0);
    });
    await t.test("parallel workers claim one submission and a second worker cannot steal it", async () => {
      let release, reached;
      const gate = new Promise(resolve => { release = resolve; });
      const entered = new Promise(resolve => { reached = resolve; });
      const f = await fixture({ fetch: async url => {
        if (url.pathname === "/task/create") { reached(); await gate; return Response.json({ job_id: "salta-job" }); }
        if (url.pathname === "/task/status") return Response.json({ job_id: "salta-job", total: 1, status: "completed" });
        return Response.json({ job_id: "salta-job", items: [{ line: token, status: "joined" }] });
      } });
      const first = f.join(f.input); await entered;
      await assert.rejects(f.makeJoin()(f.input), error => error.directJoinDeferred);
      release(); await first;
      assert.equal(f.posts().length, 1);
    });
    await t.test("Dcord uses its assigned proxy, persists the accepted task and resumes without creating another job", async () => {
      const requests = []; let proxies = 0;
      const f = await fixture({ loadDcordProxy: async () => { proxies++; return "assigned-proxy"; },
        dcordClient: { run: async (accountToken, invite, options) => {
          assert.equal(accountToken, token); assert.equal(invite, "invite-code"); assert.equal(options.boost, false);
          requests.push(options);
          if (!options.existingTaskId) {
            assert.equal(options.proxy, "assigned-proxy"); await options.onTaskCreated("dcord-job");
            return { status: "verifying", taskPending: true, transportUncertain: true, dcordTaskId: "dcord-job" };
          }
          assert.equal(options.existingTaskId, "dcord-job"); assert.equal(options.proxy, undefined);
          return { status: "joined", success: true, joinStatus: "joined", dcordTaskId: "dcord-job" };
        } } });
      f.order.directJoinProvider = "dcord"; await f.saveOrder();
      await assert.rejects(f.join(f.input), error => error.directJoinWaitingCode === "dcord_join_pending");
      assert.deepEqual(await f.makeJoin()(f.input), { alreadyMember: false, pendingScreening: false });
      assert.equal(requests.length, 2); assert.equal(proxies, 1); assert.equal(f.calls.length, 0);
      const stored = (await db.query("SELECT * FROM community_direct_join_tasks")).rows[0];
      assert.equal(stored.delivery_provider, "dcord"); assert.equal(stored.job_id, "dcord-job");
      assert.ok(!JSON.stringify(stored).includes("assigned-proxy"));
    });
    await t.test("an existing provider task cannot be polled or recreated through the other service", async () => {
      const f = await fixture({ running: true, dcordClient: { run: async () => assert.fail("Must not switch provider") } });
      await assert.rejects(f.join(f.input), error => error.directJoinDeferred);
      f.order.directJoinProvider = "dcord"; await f.saveOrder();
      await assert.rejects(f.makeJoin()(f.input), error => error.directJoinWaitingCode === "direct_join_provider_mismatch");
      assert.equal(f.posts().length, 1);
    });
    await t.test("a missing Dcord proxy cannot submit or strand a submission intent", async () => {
      let ready = false;
      const f = await fixture({ loadDcordProxy: async () => { if (!ready) throw Error("Missing assigned proxy"); return "proxy"; },
        dcordClient: { run: async (_token, _invite, options) => { await options.onTaskCreated("job"); return { status: "joined", success: true, joinStatus: "joined", dcordTaskId: "job" }; } } });
      f.order.directJoinProvider = "dcord"; await f.saveOrder();
      await assert.rejects(f.join(f.input), /Missing assigned proxy/);
      assert.equal((await db.query("SELECT * FROM community_direct_join_tasks")).rows.length, 0);
      ready = true;
      assert.equal((await f.makeJoin()(f.input)).alreadyMember, false); assert.equal(f.calls.length, 0);
    });
    await t.test("removed Pulcip history prevents duplicate delivery, while confirmed failures can use Salta", async () => {
      for (const state of ["failed", "completed", "submitted"]) {
        const f = await fixture();
        await db.exec(`CREATE TABLE IF NOT EXISTS community_pulcip_join_tasks (
          order_id TEXT, guild_id TEXT, discord_user_id TEXT, attempt TEXT, state TEXT, result JSONB, updated_at TIMESTAMPTZ DEFAULT NOW());
          TRUNCATE community_pulcip_join_tasks`);
        f.order.directJoinProvider = "pulcip"; await f.saveOrder();
        await db.query("INSERT INTO community_pulcip_join_tasks (order_id,guild_id,discord_user_id,attempt,state,result) VALUES ($1,$2,$3,'0:0',$4,$5::jsonb)",
          ["order", guild, user, state, JSON.stringify(state === "completed" ? { alreadyMember: false, pendingScreening: true } : { message: "Earlier rejection" })]);
        if (state === "submitted") {
          await assert.rejects(f.join(f.input), error => error.directJoinDeferred && error.directJoinWaitingCode === "legacy_join_unconfirmed");
          f.order.communityResults[0].retryAttempt = 1; await f.saveOrder();
          await assert.rejects(f.makeJoin()(f.input), error => error.directJoinDeferred);
          assert.equal(f.calls.length, 0);
        } else if (state === "completed") {
          assert.deepEqual(await f.join(f.input), { alreadyMember: false, pendingScreening: true });
          assert.equal(f.calls.length, 0);
        } else {
          assert.deepEqual(await f.join(f.input), { alreadyMember: false, pendingScreening: false });
          assert.equal(f.posts().length, 1);
        }
      }
    });
  } finally { await db.close(); }
});

test("replacement defers an uncertain Directly join without releasing or invalidating its stock account", async () => {
  let saved;
  const order = { uniqid: "order", provider: "community", joinMethod: "directly", status: "PROCESS", amount: 1,
    communityResults: [{ discordUserId: user, state: "replacing" }] };
  const query = async (sql, params) => {
    if (sql.startsWith("SELECT payload")) return { rows: [{ payload: order }] };
    if (sql.startsWith("UPDATE tracked_orders")) saved = JSON.parse(params[1]);
    assert.ok(!sql.includes("UPDATE community_oauth_joins"));
    return { rows: [] };
  };
  const scope = { Error, pool: { query, connect: async () => ({ query, release() {} }) }, normalizeCommunityJoinMethod: value => value,
    joinCommunityDirectly: async (...args) => { assert.equal(args[3], "order"); throw Object.assign(new Error("Waiting for Salta7"), { directJoinDeferred: true }); },
    communityJoinMethodUsesAccountToken: () => true, isCommunityAccountTokenInvalid: () => false,
    getCommunityOrderJoinMethod: () => "directly", createCommunityBotInvite: () => null };
  vm.runInNewContext(`${code("runCommunityReplacement")}; this.run = runCommunityReplacement;`, scope);
  await scope.run("order", 0, { discord_user_id: user }, { guildId: guild }, "directly", "invite");
  assert.equal(saved.status, "PAUSED"); assert.equal(saved.waitingCode, "salta7_join_pending");
  assert.equal(saved.communityResults[0].state, "queued");
  assert.equal(saved.communityResults[0].authorizationStatus, undefined);
});

test("Directly uses Salta without any Gateway, Onliner or removed provider dependency", async () => {
  const calls = [];
  const run = vm.runInNewContext(`(${code("joinCommunityDirectly")})`, {
    extractDiscordInviteCode: () => "code",
    communityDirectJoin: async value => { calls.push(value); return { alreadyMember: false }; }
  });
  await run({ guildId: guild }, "discord.gg/code", { encrypted_account_token: "encrypted" }, "order");
  assert.equal(calls.length, 1); assert.equal(calls[0].orderId, "order");
  assert.equal(calls[0].guildId, guild); assert.equal(calls[0].invite, "code");
});

test("real delivery skips an account failure and pauses the queue for an uncertain task or missing invite", async () => {
  for (const waitingCode of [null, "salta7_join_pending", "discord_invite_not_found"]) {
    const inviteMissing = waitingCode === "discord_invite_not_found";
    let order = { uniqid: "order", provider: "community", status: "PROCESS", serverId: guild, joinMethod: "directly", amount: 2, delay: 1,
      communityResults: [{ discordUserId: user, state: "queued" }, { discordUserId: "next-member", state: "queued" }] };
    const stockUpdates = [], attempts = [];
    const query = async (sql, params = []) => {
      if (sql.startsWith("SELECT payload FROM")) return { rows: [{ payload: structuredClone(order) }], rowCount: 1 };
      if (sql.startsWith("SELECT payload->>")) return { rows: [{ status: order.status, delay: "1", added: order.added, speed_profile: "safe" }], rowCount: 1 };
      if (sql.includes("UPDATE community_oauth_joins")) stockUpdates.push(params);
      if (sql.includes("SET payload = $2::jsonb")) order = JSON.parse(params[1]);
      return { rows: [], rowCount: 1 };
    };
    const scope = { Error, pool: { query, connect: async () => ({ query, release() {} }) },
      getCommunityOrderJoinMethod: () => "directly", normalizeCommunitySpeedProfile: () => "safe", getCommunitySpeedDelay: () => 0,
      communityMemberPresenceCache: new Map(), updateCommunityMemberServerMembershipCache() {}, createCommunityBotInvite: () => null,
      communityInvalidInviteDetails: "Discord invite could not be found. Enter a new invite to resume delivery.",
      communityJoinMethodUsesAccountToken: () => true, isCommunityAccountTokenInvalid: error => error.accountTokenInvalid === true,
      joinCommunityDirectly: async (_config, _invite, member, orderId) => {
        assert.equal(orderId, "order"); attempts.push(member.discord_user_id);
        if (member.discord_user_id === user) throw Object.assign(new Error("Salta7 could not deliver this member."),
          waitingCode ? { directJoinDeferred: true, ...(inviteMissing ? { code: waitingCode } : {}) } : { accountTokenInvalid: true });
        return { alreadyMember: false };
      } };
    vm.runInNewContext(`${code("resetCommunityResultVerification")}\n${code("runCommunityOrder")};this.run=runCommunityOrder;`, scope);
    await scope.run(structuredClone(order), [{ discord_user_id: user }, { discord_user_id: "next-member" }], { guildId: guild });
    if (waitingCode) {
      assert.equal(order.status, "PAUSED"); assert.equal(order.waitingCode, waitingCode);
      assert.ok(order.communityResults.every(result => result.state === "queued"));
      assert.equal(stockUpdates.length, 0); assert.deepEqual(attempts, [user]);
      if (inviteMissing) {
        assert.equal(order.details, scope.communityInvalidInviteDetails);
        assert.equal(order.activeDelay, null);
        assert.equal(order.nextMemberAt, null);
      }
    } else {
      assert.equal(order.status, "PARTIAL"); assert.equal(order.added, 1);
      assert.deepEqual(order.communityResults.map(result => result.state), ["failed", "joined"]);
      assert.equal(stockUpdates[0][2], true); assert.equal(stockUpdates[1][2], false);
      assert.deepEqual(attempts, [user, "next-member"]);
    }
  }
});
