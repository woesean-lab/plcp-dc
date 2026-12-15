import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import crypto from "node:crypto";
import { createCommunityServerQueue, COMMUNITY_SERVER_QUEUE_SQL } from "./community-server-queue.mjs";
import { COMMUNITY_INVITE_CHECK_RATE_LIMITED_CODE, COMMUNITY_SERVER_QUEUE_MESSAGE, isCommunityServerQueued } from "../shared/community-server-queue.mjs";

const runtime = new URL("../output/category-transfer-test/node_modules/@electric-sql/pglite/dist/index.js", import.meta.url);
const guild = "111111111111111111", otherGuild = "222222222222222222";
const source = fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
const ast = ts.createSourceFile("index.mjs", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const code = name => ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(ast);

test("same-server queue PostgreSQL integration", { skip: !fs.existsSync(runtime) }, async t => {
  const { PGlite } = await import(runtime.href);
  const db = new PGlite();
  await db.exec(`CREATE TABLE tracked_orders (uniqid TEXT PRIMARY KEY, payload JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
    CREATE TABLE community_order_worker_leases (order_id TEXT PRIMARY KEY, owner_token TEXT, expires_at TIMESTAMPTZ);`);
  await db.exec(COMMUNITY_SERVER_QUEUE_SQL);
  let tail = Promise.resolve();
  const query = async (sql, args = []) => {
    const result = await db.query(sql, args);
    return { ...result, rowCount: result.rows.length || result.affectedRows || 0 };
  };
  // PGlite uses one SQL connection. Serialize test transactions; all queue SQL
  // executes in PostgreSQL, while advisory-lock calls are the only test stub.
  const pool = { query: async (sql, args) => { await tail; return query(sql, args); },
    connect: async () => {
      let unlock;
      return { query: async (sql, args) => {
        if (sql === "BEGIN") { const previous = tail; tail = new Promise(resolve => { unlock = resolve; }); await previous; }
        if (sql.includes("pg_advisory_xact_lock")) return { rows: [], rowCount: 0 };
        try { return await query(sql, args); }
        finally { if (sql === "COMMIT" || sql === "ROLLBACK") { unlock?.(); unlock = null; } }
      }, release() {} };
    }
  };
  const queue = createCommunityServerQueue({ pool });
  const seed = async (id, patch = {}, second = 0) => {
    const payload = { uniqid: id, provider: "community", serverId: guild, status: "PROCESS", amount: 250, added: 14,
      categoryName: "Online", communityResults: [{ discordUserId: "member", state: "queued" }], ...patch };
    await query("INSERT INTO tracked_orders (uniqid, payload, created_at) VALUES ($1, $2::jsonb, $3)", [id, JSON.stringify(payload), new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString()]);
    return payload;
  };
  const read = async id => (await query("SELECT payload FROM tracked_orders WHERE uniqid=$1", [id])).rows[0].payload;
  const status = (id, value) => query("UPDATE tracked_orders SET payload=jsonb_set(payload,'{status}',to_jsonb($2::text)) WHERE uniqid=$1", [id, value]);
  const patchOrder = (id, changes) => query("UPDATE tracked_orders SET payload=payload || $2::jsonb WHERE uniqid=$1", [id, JSON.stringify(changes)]);
  const reset = () => db.exec("TRUNCATE tracked_orders, community_server_delivery_leases, community_order_worker_leases");
  try {
    await t.test("simultaneous Online/Offline orders share one server slot and retain progress", async () => {
      await seed("first"); await seed("second", { categoryName: "Offline" }, 1);
      const results = await Promise.all([queue.acquire("first", "worker-a"), createCommunityServerQueue({ pool }).acquire("second", "worker-b")]);
      assert.equal(results.filter(result => result.claimed).length, 1);
      const waiting = await read("second");
      assert.equal(isCommunityServerQueued(waiting), true); assert.equal(waiting.added, 14); assert.equal(waiting.amount, 250);
      assert.equal(waiting.details, COMMUNITY_SERVER_QUEUE_MESSAGE); assert.equal(waiting.queuedBehindOrderId, "first");
      assert.equal((await queue.acquire("first", "duplicate")).claimed, false);
    });
    await reset();
    await t.test("creation can classify a new order inside its stock reservation transaction without committing it", async () => {
      await seed("first");
      const client = await pool.connect(); await client.query("BEGIN");
      const next = { uniqid: "new-order", provider: "community", serverId: guild, status: "PROCESS", amount: 500, added: 0 };
      await client.query("INSERT INTO tracked_orders (uniqid,payload,created_at) VALUES ($1,$2::jsonb,NOW())", [next.uniqid, JSON.stringify(next)]);
      assert.equal(isCommunityServerQueued(await queue.prepare(next, client, true)), true);
      await client.query("ROLLBACK"); client.release();
      assert.equal((await query("SELECT * FROM tracked_orders WHERE uniqid='new-order'")).rows.length, 0);
    });
    await reset();
    await t.test("different servers proceed independently and existing running work has priority", async () => {
      await seed("older-waiting", { status: "WAITING" }); await seed("running", {}, 1); await seed("unrelated", { serverId: otherGuild }, 2);
      await query("INSERT INTO community_order_worker_leases VALUES ('running','existing',NOW()+INTERVAL '60 seconds')");
      const active = await queue.acquire("running", "owner");
      assert.equal(active.claimed, true); assert.equal((await queue.acquire("unrelated", "other")).claimed, true);
      assert.equal(isCommunityServerQueued(await queue.prepare(await read("older-waiting"))), true);
      await status("running", "PAUSED"); await queue.release(guild, "running", "owner");
      assert.equal((await queue.acquire("older-waiting", "older")).claimed, false, "a paused active head retains priority over an older queued order");
    });
    await reset();
    await t.test("paused heads retain their place; finished heads release FIFO work without a Monitor", async () => {
      await seed("paused", { status: "PAUSED" }); await seed("second", {}, 1); await seed("third", {}, 2);
      assert.equal((await queue.acquire("second", "b")).claimed, false);
      assert.equal((await queue.acquire("third", "c")).claimed, false);
      assert.equal((await read("third")).queuedBehindOrderId, "paused");
      assert.equal((await queue.waiting()).length, 1);
      await status("paused", "COMPLETED");
      const ready = await queue.prepare(await read("second"));
      assert.equal(ready.status, "RECOVERING"); assert.equal(ready.waitingCode, "server_queue_ready");
      assert.equal(ready.queuedBehindOrderId, null);
      assert.equal((await queue.waiting())[0].uniqid, "second");
      await status("second", "PROCESS");
      assert.equal((await queue.acquire("second", "b")).claimed, true);
      const third = await queue.prepare(await read("third"));
      assert.equal(isCommunityServerQueued(third), true); assert.equal(third.queuedBehindOrderId, "second");
    });
    await reset();
    await t.test("a stopped order that needs a new invite yields its slot without losing progress", async () => {
      const blocked = await seed("missing", { status: "PAUSED", waitingCode: "discord_invite_not_found" });
      const next = await seed("next", { status: "WAITING", waitingCode: "server_order_queue", queuedBehindOrderId: "missing" }, 1);
      const ready = await queue.prepare(next);
      assert.equal(ready.status, "RECOVERING");
      assert.equal(ready.queuedBehindOrderId, null);
      assert.deepEqual(await read("missing"), blocked);
      await status("next", "PROCESS");
      assert.equal((await queue.acquire("next", "owner")).claimed, true);

      await patchOrder("missing", { status: "WAITING", waitingCode: "invite_replaced" });
      const requeued = await queue.prepare(await read("missing"));
      assert.equal(isCommunityServerQueued(requeued), true);
      assert.equal(requeued.queuedBehindOrderId, "next");
      assert.equal(requeued.added, blocked.added);
      assert.deepEqual(requeued.communityResults, blocked.communityResults);
      await status("next", "COMPLETED");
      await queue.release(guild, "next", "owner");
      assert.equal((await queue.prepare(requeued)).status, "RECOVERING");
    });
    await reset();
    await t.test("legacy waiting and recovering orders with a missing invite also yield their slot", async () => {
      for (const blockedStatus of ["WAITING", "RECOVERING"]) {
        await reset();
        const blocked = await seed("missing", { status: blockedStatus, waitingCode: "discord_invite_not_found" });
        const next = await seed("next", { status: "WAITING", waitingCode: "server_order_queue" }, 1);
        assert.equal((await queue.prepare(next)).status, "RECOVERING");
        assert.deepEqual(await read("missing"), blocked);
      }
    });
    await reset();
    await t.test("a stopped worker holds the server through guild and order lease cleanup", async () => {
      for (const cleanup of ["stale guild lease", "released guild lease", "no guild lease"]) {
        await reset();
        await seed("missing");
        await seed("next", {}, 1);
        assert.equal((await queue.acquire("missing", "owner")).claimed, true);
        await query("INSERT INTO community_order_worker_leases VALUES ('missing','owner',NOW()+INTERVAL '60 seconds')");
        await patchOrder("missing", { status: "PAUSED", waitingCode: "discord_invite_not_found" });
        assert.equal((await queue.acquire("next", "next-owner")).claimed, false, "the live guild lease is exclusive");

        await query("UPDATE community_server_delivery_leases SET expires_at=NOW()-INTERVAL '1 second'");
        if (cleanup === "no guild lease") await query("DELETE FROM community_server_delivery_leases WHERE order_id='missing'");
        assert.equal((await queue.prepare(await read("next"))).queuedBehindOrderId, "missing", "the live order worker is still cleaning up");

        await query("DELETE FROM community_order_worker_leases WHERE order_id='missing'");
        if (cleanup === "released guild lease") {
          await queue.release(guild, "missing", "owner");
          assert.equal((await query("SELECT * FROM community_server_delivery_leases")).rows.length, 0);
        }
        assert.equal((await queue.prepare(await read("next"))).status, "RECOVERING");
        assert.equal((await read("missing")).status, "PAUSED");
        await status("next", "PROCESS");
        assert.equal((await queue.acquire("next", "next-owner")).claimed, true);
      }
    });
    await reset();
    await t.test("background recovery retries the previous lease holder before an older queued order", async () => {
      await seed("recovering", {}, 1);
      assert.equal((await queue.acquire("recovering", "interrupted")).claimed, true);
      await seed("older", { status: "WAITING", waitingCode: "server_order_queue" });
      await patchOrder("recovering", { status: "RECOVERING", waitingCode: "server_restart_resume" });
      await query("UPDATE community_server_delivery_leases SET expires_at=NOW()-INTERVAL '1 second'");
      await seed("other-recovery", { serverId: otherGuild, status: "RECOVERING", waitingCode: "server_restart_resume" });

      const attempts = [];
      const scope = { communityRecoveryRunning: false, pool, communityServerQueue: queue,
        activateWaitingCommunityOrder: async order => attempts.push(order.uniqid), console };
      vm.runInNewContext(code("recoverInterruptedCommunityOrders") + ";this.recover=recoverInterruptedCommunityOrders;", scope);
      await scope.recover();
      await scope.recover();
      assert.deepEqual(attempts, ["recovering", "other-recovery", "recovering", "other-recovery"]);
      assert.equal(isCommunityServerQueued(await read("older")), true);
    });
    await reset();
    await t.test("background scans start Members delivery when the bot becomes available without opening Monitor", async () => {
      await seed("awaiting-bot", { status: "WAITING", waitingCode: "discord_missing" });
      await seed("same-server-next", { status: "WAITING", waitingCode: "server_order_queue" }, 1);
      await seed("bot-lost-access", { serverId: otherGuild, status: "WAITING", waitingCode: "discord_403" });
      await seed("manual-pause", { serverId: "333333333333333333", status: "PAUSED", waitingCode: "manual_pause" });
      await seed("missing-invite", { serverId: "444444444444444444", status: "WAITING", waitingCode: "discord_invite_not_found" });
      await seed("invite-restriction", { serverId: "555555555555555555", status: "INVITES PAUSED", waitingCode: "discord_guild_invites_limited" });

      const installed = new Set();
      const checked = [];
      const started = [];
      const scope = {
        communityRecoveryRunning: false, pool, communityServerQueue: queue, console,
        async activateWaitingCommunityOrder(candidate) {
          const order = await queue.prepare(candidate);
          checked.push([order.uniqid, order.waitingCode]);
          if (order.waitingCode === "server_order_queue") return order;
          if (!installed.has(order.serverId)) {
            await patchOrder(order.uniqid, { waitingCode: "discord_404" });
            return read(order.uniqid);
          }
          await patchOrder(order.uniqid, { waitingCode: null, status: "PROCESS" });
          started.push(order.uniqid);
          return read(order.uniqid);
        }
      };
      vm.runInNewContext(code("recoverInterruptedCommunityOrders") + ";this.recover=recoverInterruptedCommunityOrders;", scope);
      await scope.recover();
      assert.deepEqual(checked, [["awaiting-bot", "discord_missing"], ["bot-lost-access", "discord_403"]]);
      assert.deepEqual(started, []);
      assert.equal((await read("awaiting-bot")).waitingCode, "discord_404");

      installed.add(guild);
      installed.add(otherGuild);
      await scope.recover();
      await scope.recover();
      assert.deepEqual(started, ["awaiting-bot", "bot-lost-access"]);
      assert.equal((await read("awaiting-bot")).status, "PROCESS");
      assert.equal((await read("awaiting-bot")).added, 14);
      assert.equal((await read("same-server-next")).queuedBehindOrderId, "awaiting-bot");
      assert.ok(checked.every(([id]) => ["awaiting-bot", "bot-lost-access", "same-server-next"].includes(id)));
    });
    await reset();
    await t.test("background recovery includes transient and manual recovery without selecting blocked orders", async () => {
      for (const waitingCode of ["discord_429", "discord_502", "discord_unknown", "discord_invite_check_rate_limited", "manual_error_resume"]) {
        await reset();
        await seed("interrupted", { status: "RECOVERING", waitingCode, recoveryRetryAt: "invalid deadline" });
        await seed("missing", { serverId: otherGuild, status: "RECOVERING", waitingCode: "discord_invite_not_found" });
        await seed("manual-wait", { serverId: "333333333333333333", status: "WAITING", waitingCode: "discord_unknown" });
        await seed("blocked", { serverId: "444444444444444444", status: "RECOVERING", waitingCode: "order_blocked" });
        assert.deepEqual((await queue.waiting()).map(order => order.uniqid), ["interrupted"]);
      }
    });
    await reset();
    await t.test("recovery backoff defers the server head and leaves an independent server ready", async () => {
      await seed("recovering", {}, 1);
      assert.equal((await queue.acquire("recovering", "interrupted")).claimed, true);
      await seed("older", { status: "WAITING", waitingCode: "server_order_queue" });
      const { retryAt } = (await query("SELECT (EXTRACT(EPOCH FROM NOW()) * 1000 + 60000)::bigint AS \"retryAt\"")).rows[0];
      await patchOrder("recovering", { status: "RECOVERING", waitingCode: "discord_429", recoveryRetryAt: Number(retryAt) });
      await query("UPDATE community_server_delivery_leases SET expires_at=NOW()-INTERVAL '1 second'");
      await seed("other-recovery", { serverId: otherGuild, status: "RECOVERING", waitingCode: "discord_502" });

      assert.deepEqual((await queue.waiting()).map(order => order.uniqid), ["other-recovery"]);
      await patchOrder("recovering", { recoveryRetryAt: 1 });
      assert.deepEqual((await queue.waiting()).map(order => order.uniqid), ["recovering", "other-recovery"]);
    });
    await reset();
    await t.test("Create Invite recovery can verify its saved guild during an invite-only backoff", async () => {
      const inviteBackoff = { status: "RECOVERING", waitingCode: COMMUNITY_INVITE_CHECK_RATE_LIMITED_CODE, recoveryRetryAt: Date.now() + 60_000, added: 0 };
      await seed("create-invite", { ...inviteBackoff, joinMethod: "create_invite" });
      await seed("follower", { status: "WAITING", waitingCode: "server_order_queue" }, 1);
      await seed("experimental", { ...inviteBackoff, joinMethod: "experimental_join", serverId: otherGuild });
      await seed("directly", { ...inviteBackoff, joinMethod: "directly", serverId: "333333333333333333" });
      await seed("guild-backoff", { ...inviteBackoff, joinMethod: "create_invite", waitingCode: "discord_429", serverId: "444444444444444444" });
      await seed("invalid-guild", { ...inviteBackoff, joinMethod: "create_invite", serverId: "invalid" });
      await seed("legacy", { ...inviteBackoff, serverId: "555555555555555555" });

      assert.deepEqual((await queue.waiting()).map(order => order.uniqid), ["create-invite"]);
      assert.equal((await queue.prepare(await read("follower"))).queuedBehindOrderId, "create-invite");
      assert.equal((await read("create-invite")).added, 0);
    });
    await reset();
    await t.test("requeue only clears obsolete invite backoff for Create Invite recovery", async () => {
      const cases = [
        { joinMethod: "create_invite", waitingCode: COMMUNITY_INVITE_CHECK_RATE_LIMITED_CODE, clearBackoff: true },
        { joinMethod: "create_invite", waitingCode: "discord_429", clearBackoff: false },
        { joinMethod: "directly", waitingCode: COMMUNITY_INVITE_CHECK_RATE_LIMITED_CODE, clearBackoff: false }
      ];
      for (const { joinMethod, waitingCode, clearBackoff } of cases) {
        await reset();
        await seed("active");
        assert.equal((await queue.acquire("active", "owner")).claimed, true);
        const retryAt = Date.now() + 60_000;
        const recovering = await seed("recovering", { status: "RECOVERING", waitingCode, joinMethod, recoveryRetryAt: retryAt }, 1);
        const queued = await queue.prepare(recovering);
        assert.equal(isCommunityServerQueued(queued), true);
        assert.equal(queued.queuedBehindOrderId, "active");
        assert.equal((await read("recovering")).recoveryRetryAt, clearBackoff ? null : retryAt);

        await status("active", "COMPLETED");
        await queue.release(guild, "active", "owner");
        const ready = await queue.prepare(queued);
        assert.equal(ready.waitingCode, "server_queue_ready");
        assert.equal(ready.recoveryRetryAt, clearBackoff ? null : retryAt);
        assert.deepEqual((await queue.waiting()).map(order => order.uniqid), clearBackoff ? ["recovering"] : []);
      }
    });
    await reset();
    await t.test("live cancelled workers hold their slot until cleanup; terminal orders never block afterward", async () => {
      for (const terminal of ["COMPLETED", "PARTIAL", "ERROR", "CANCELLED"]) {
        await reset(); await seed("first"); await seed("second", {}, 1);
        await queue.acquire("first", "a"); await status("first", terminal);
        assert.equal((await queue.acquire("second", "b")).claimed, false);
        assert.equal((await read("second")).queuedBehindOrderId ?? null, null);
        await queue.release(guild, "first", "a");
        assert.equal((await queue.prepare(await read("second"))).status, "RECOVERING");
        await status("second", "PROCESS"); assert.equal((await queue.acquire("second", "b")).claimed, true);
      }
    });
    await reset();
    await t.test("a live lease moved to another server can block cleanup without exposing its monitor", async () => {
      await seed("moved"); await seed("waiting", {}, 1);
      await queue.acquire("moved", "owner");
      assert.equal((await queue.prepare(await read("waiting"))).queuedBehindOrderId, "moved");
      await query("UPDATE tracked_orders SET payload=jsonb_set(payload,'{serverId}',to_jsonb($2::text)) WHERE uniqid=$1", ["moved", otherGuild]);
      const waiting = await queue.prepare(await read("waiting"));
      assert.equal(isCommunityServerQueued(waiting), true); assert.equal(waiting.queuedBehindOrderId, null);
    });
    await reset();
    await t.test("expired leases resume their unfinished order; stale owners cannot release a new worker", async () => {
      await seed("first"); await seed("second", {}, 1); await queue.acquire("first", "old");
      await query("UPDATE community_server_delivery_leases SET expires_at=NOW()-INTERVAL '1 second'");
      assert.equal((await queue.acquire("second", "newer")).claimed, false);
      assert.equal((await createCommunityServerQueue({ pool }).acquire("first", "replacement")).claimed, true);
      await queue.release(guild, "first", "old");
      assert.equal((await queue.acquire("second", "newer")).claimed, false);
      assert.equal(await queue.renew(guild, "first", "old"), false);
      assert.equal(await queue.renew(guild, "first", "replacement"), true);
    });
    await reset();
    await t.test("ownership checks stop paused workers and require both live leases", async () => {
      await seed("first"); await queue.acquire("first", "a");
      await query("INSERT INTO community_order_worker_leases VALUES ('first','a',NOW()+INTERVAL '60 seconds')");
      assert.equal(await queue.owns(guild, "first", "a"), true);
      assert.equal(await queue.owns(otherGuild, "first", "a"), false);
      await status("first", "PAUSED"); assert.equal(await queue.owns(guild, "first", "a"), false);
      await status("first", "PROCESS");
      await query("UPDATE community_order_worker_leases SET expires_at=NOW()-INTERVAL '1 second'");
      assert.equal(await queue.owns(guild, "first", "a"), false);
    });
    await reset();
    await t.test("the production worker wrapper claims both leases, blocks another order and releases on completion", async () => {
      const first = await seed("first"); const second = await seed("second", {}, 1);
      const scope = { pool, communityServerQueue: queue, communityWorkerInstanceId: "test", communityWorkerLeaseSeconds: 60, crypto,
        setInterval: () => ({ unref() {} }), clearInterval() {}, console };
      vm.runInNewContext(code("withCommunityServerDeliveryLease") + ";this.withLease=withCommunityServerDeliveryLease;", scope);
      let calls = 0;
      await scope.withLease(first, async (_order, canContinue) => {
        calls++; assert.equal(await canContinue(), true);
        assert.equal(await scope.withLease(second, async () => { assert.fail("parallel server delivery"); }), false);
        await status("first", "COMPLETED");
      });
      assert.equal(calls, 1);
      assert.equal((await query("SELECT * FROM community_order_worker_leases")).rows.length, 0);
      assert.equal((await queue.prepare(await read("second"))).status, "RECOVERING");
    });
    await reset();
    await t.test("a replacement queues safely behind its order's existing worker", async () => {
      await seed("first"); await queue.acquire("first", "a");
      assert.equal((await queue.acquire("first", "replacement", true)).claimed, false);
      assert.equal(isCommunityServerQueued(await read("first")), true);
      assert.equal((await read("first")).queuedBehindOrderId ?? null, null);
      assert.equal(isCommunityServerQueued(await queue.prepare(await read("first"))), true);
      await queue.release(guild, "first", "a");
      assert.equal((await queue.prepare(await read("first"))).status, "RECOVERING");
    });
    await reset();
    await t.test("an in-flight replacement saves its result without stranding the next replacement", async () => {
      await seed("first", { amount: 2, communityResults: [
        { discordUserId: "member-a", state: "replacing" }, { discordUserId: "member-b", state: "replacing" }
      ] });
      await queue.acquire("first", "a");
      const scope = { pool: { ...pool, query: (sql, args) => sql.includes("UPDATE community_oauth_joins")
        ? Promise.resolve({ rows: [], rowCount: 1 }) : pool.query(sql, args) },
        normalizeCommunityJoinMethod: value => value, communityMemberPresenceCache: new Map(),
        resetCommunityResultVerification: (current, patch) => ({ ...current, ...patch }), COMMUNITY_SERVER_QUEUE_MESSAGE,
        joinCommunityDirectly: async () => {
          await queue.acquire("first", "next-replacement", true);
          return { alreadyMember: true };
        } };
      vm.runInNewContext(code("runCommunityReplacement") + ";this.run=runCommunityReplacement;", scope);
      await scope.run("first", 0, { discord_user_id: "member-a" }, { guildId: guild }, "directly", "invite");
      const saved = await read("first");
      assert.equal(isCommunityServerQueued(saved), true);
      assert.equal(saved.communityResults[0].state, "already_member");
      assert.equal(saved.communityResults[1].state, "replacing");
      await queue.release(guild, "first", "a");
      assert.equal((await queue.prepare(saved)).status, "RECOVERING");
    });
  } finally { await db.close(); }
});

test("public snapshots expose the queue head only while queued and explicitly clear stale monitor links", () => {
  const scope = { canPublicLeaveAll: () => false, getCustomerReactionSummary: () => ({}), hideCommunityLeaveInformation: order => order };
  vm.runInNewContext(code("sanitizePublicCommunityOrder") + ";this.sanitize=sanitizePublicCommunityOrder;", scope);
  const queued = { uniqid: "waiting", provider: "community", status: "WAITING", waitingCode: "server_order_queue", queuedBehindOrderId: "active" };
  const shown = scope.sanitize(queued);
  assert.equal(shown.queuedBehindOrderId, "active");
  for (const patch of [{ status: "PROCESS" }, { status: "COMPLETED" }, { waitingCode: "discord_missing" }, { provider: "dcord" },
    { queuedBehindOrderId: "waiting" }, { queuedBehindOrderId: null }, { queuedBehindOrderId: "" }, { queuedBehindOrderId: "x".repeat(161) }]) {
    const next = scope.sanitize({ ...queued, ...patch });
    assert.equal(next.queuedBehindOrderId, null);
    assert.equal({ ...shown, ...next }.queuedBehindOrderId, null, "merged live snapshots must clear the old link");
  }
  assert.equal(queued.queuedBehindOrderId, "active", "serialization must not mutate stored state");
});

test("the real recovery scanner advances persisted server queues without any status request", async () => {
  const queued = { uniqid: "waiting", provider: "community", status: "WAITING", waitingCode: "server_order_queue" };
  const started = [];
  const scope = { communityRecoveryRunning: false, pool: { query: async () => ({ rows: [] }) },
    communityServerQueue: { waiting: async () => [queued] }, activateWaitingCommunityOrder: async order => started.push(order), console };
  vm.runInNewContext(code("recoverInterruptedCommunityOrders") + ";this.recover = recoverInterruptedCommunityOrders;", scope);
  await scope.recover(); assert.deepEqual(started, [queued]); assert.equal(scope.communityRecoveryRunning, false);
});

test("the real member worker stops before any join when its server lease is lost", async () => {
  const scope = { getCommunityOrderJoinMethod: () => "directly", pool: { query: async () => { throw Error("No database or join work expected"); } } };
  vm.runInNewContext(code("runCommunityOrder") + ";this.run = runCommunityOrder;", scope);
  await scope.run({ uniqid: "waiting", amount: 1, added: 0 }, [{ discord_user_id: "account" }], {}, async () => false);
});

test("a replacement cannot submit a member after losing server ownership during authorization", async () => {
  let owned = true;
  const scope = { normalizeCommunityJoinMethod: value => value,
    loadCommunityAccessToken: async () => { owned = false; return "test-credential"; },
    addCommunityGuildMember: async () => assert.fail("A replacement must not join after its lease is lost") };
  vm.runInNewContext(code("runCommunityReplacement") + ";this.run=runCommunityReplacement;", scope);
  await scope.run("first", 0, { discord_user_id: "member" }, {}, "create_invite", "invite", async () => owned);
});
