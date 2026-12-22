import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { getCustomerReactionSummary, initializeCustomerReactionQuota } from "../server/customer-order-reactions.mjs";

const source = ts.createSourceFile("index.mjs", fs.readFileSync(new URL("../server/index.mjs", import.meta.url), "utf8"), ts.ScriptTarget.Latest, true);
const code = name => source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(source);

function fixture() {
  const releases = [], queries = [];
  let acquired = true, unlock = true, acquisitionError = false, work = async () => {};
  const scope = { serviceRunsWeb: true, communityReactionJobsActive: false, communityReactionJobsLockKey: 123,
    console: { error() {} }, processCommunityReactionJobsUnlocked: () => work(), pool: { async query(sql) {
      assert.match(sql, /SET status = 'web_pending' WHERE status = 'pending'/);
      return { rows: [] };
    }, async connect() {
      return { async query(input) {
        queries.push(input); assert.equal(input.query_timeout, 5_000);
        if (input.text.includes("pg_try_advisory_lock")) {
          if (acquisitionError) throw Error("acquisition timeout");
          return { rows: [{ acquired }] };
        }
        if (unlock === "error") throw Error("unlock timeout");
        return { rows: [{ released: unlock }] };
      }, release(discard) { releases.push(discard); } };
    } }
  };
  vm.runInNewContext(code("processCommunityReactionJobs") + ";this.run=processCommunityReactionJobs;", scope);
  return { scope, releases, queries, run: scope.run, work(fn) { work = fn; }, lock(value) { acquired = value; }, unlock(value) { unlock = value; }, failAcquisition(value) { acquisitionError = value; } };
}

test("overlapping ticks never send concurrently and the next tick runs after completion", async () => {
  const f = fixture(); let finish, entered;
  const started = new Promise(resolve => { entered = resolve; });
  let calls = 0;
  f.work(() => { calls++; entered(); return new Promise(resolve => { finish = resolve; }); });
  const first = f.run(); await started;
  await f.run(); assert.equal(calls, 1);
  finish(); await first;
  assert.deepEqual(f.releases, [false]);
  f.work(async () => { calls++; }); await f.run();
  assert.equal(calls, 2); assert.equal(f.scope.communityReactionJobsActive, false);
});

test("the standalone Onliner role does not run the new web queue", async () => {
  const f = fixture(); f.scope.serviceRunsWeb = false;
  f.work(async () => assert.fail("the Onliner must not process web-owned jobs"));
  await f.run(); assert.equal(f.queries.length, 0); assert.equal(f.releases.length, 0);
});

test("failed or timed-out unlocks destroy the session so a pooled lock cannot survive until restart", async () => {
  for (const failure of [false, "error"]) {
    const f = fixture(); f.unlock(failure);
    await f.run();
    assert.deepEqual(f.releases, [true]);
    assert.equal(f.scope.communityReactionJobsActive, false);
    f.unlock(true); await f.run(); assert.deepEqual(f.releases, [true, false]);
  }
});

test("uncertain lock acquisition discards its session and a worker failure still releases a valid lock", async () => {
  const f = fixture(); f.failAcquisition(true);
  await assert.rejects(f.run(), /acquisition timeout/);
  assert.deepEqual(f.releases, [true]); assert.equal(f.scope.communityReactionJobsActive, false);
  f.failAcquisition(false); f.work(async () => { throw Error("account work failed"); });
  await assert.rejects(f.run(), /account work failed/);
  assert.deepEqual(f.releases, [true, false]); assert.equal(f.scope.communityReactionJobsActive, false);
});

test("a replica that does not own the queue neither sends nor unlocks another worker", async () => {
  const f = fixture(); f.lock(false); f.work(async () => assert.fail("must not send"));
  await f.run(); assert.deepEqual(f.releases, [false]); assert.equal(f.queries.length, 1);
});

test("optional read-only diagnosis stops delaying the queue after its deadline", async () => {
  let expire, cleared = false;
  const scope = { diagnoseCommunityReactionFailure: () => new Promise(() => {}),
    getDiscordRequestFailureDetails: () => "Discord reaction HTTP 403.",
    setTimeout(fn, delay) { assert.equal(delay, 15_000); expire = fn; return 1; },
    clearTimeout(id) { assert.equal(id, 1); cleared = true; } };
  vm.runInNewContext(code("diagnoseCommunityReactionFailureWithDeadline") + ";this.run=diagnoseCommunityReactionFailureWithDeadline;", scope);
  const result = scope.run({}, {}, {}); expire();
  assert.match(await result, /HTTP 403.*Diagnosis timed out/); assert.equal(cleared, true);
});

test("a failed diagnosis preserves the original Discord error instead of changing the send result", async () => {
  const scope = { diagnoseCommunityReactionFailure: async () => { throw Error("diagnostic failure"); },
    getDiscordRequestFailureDetails: () => "Discord reaction HTTP 404.", setTimeout: () => 1, clearTimeout() {} };
  vm.runInNewContext(code("diagnoseCommunityReactionFailureWithDeadline") + ";this.run=diagnoseCommunityReactionFailureWithDeadline;", scope);
  assert.match(await scope.run({}, {}, {}), /HTTP 404.*Diagnosis could not complete/);
});

test("progress updates bound the order row lock and roll back instead of holding the reaction queue indefinitely", async () => {
  const statements = []; let released = false;
  const scope = { pool: { async connect() { return { async query(sql) {
    statements.push(sql);
    if (sql.includes("FOR UPDATE")) throw Error("lock timeout");
    return { rows: [] };
  }, release() { released = true; } }; } } };
  vm.runInNewContext(code("updateCommunityReactionResult") + ";this.run=updateCommunityReactionResult;", scope);
  await assert.rejects(scope.run({ order_id: "order" }, {}), /lock timeout/);
  assert.ok(statements.indexOf("SET LOCAL lock_timeout = '5s'") < statements.findIndex(sql => sql.includes("FOR UPDATE")));
  assert.equal(statements.at(-1), "ROLLBACK"); assert.equal(released, true);
});

test("the real worker persists the quota anchor atomically when the final initial reaction completes", async () => {
  const assignment = (discordUserId, reactionState) => ({ discordUserId, reactionState, reactionEmoji: "👍" });
  let order = { uniqid: "order", provider: "community", status: "COMPLETED", amount: 3,
    reactionQuotaMode: "rolling", reactionDailyLimit: 50, reactionFirstDayLimit: 3,
    categoryAllocations: [{ reactionUseEnabled: true, isPeriodic: true, expiredAt: "2099-01-01" }],
    communityResults: [], reactionRequests: [
      { id: "initial", source: "customer", quotaDay: "initial", assignments: [assignment("a", "completed"), assignment("b", "pending"), assignment("c", "pending"), assignment("d", "failed")] },
      { id: "admin", assignments: [assignment("e", "pending")] }
    ] };
  const statements = [];
  const scope = { initializeCustomerReactionQuota, pool: { async connect() {
    return { async query(sql, params) {
      statements.push(sql);
      if (sql.includes("FOR UPDATE")) return { rows: [{ payload: structuredClone(order) }] };
      if (sql.startsWith("UPDATE tracked_orders")) order = JSON.parse(params[1]);
      return { rows: [] };
    }, release() {} };
  } } };
  vm.runInNewContext(code("updateCommunityReactionResult") + ";this.run=updateCommunityReactionResult;", scope);
  const finish = (requestId, userId, reactionCompletedAt) => scope.run({ order_id: "order", request_id: requestId, discord_user_id: userId, emoji: "👍" }, { reactionState: "completed", reactionCompletedAt });
  await finish("initial", "b", "2026-11-25T09:00:00.000Z");
  assert.ok(!order.reactionQuotaAnchorAt);
  await finish("admin", "e", "2026-11-25T09:00:01.000Z");
  assert.ok(!order.reactionQuotaAnchorAt);
  const completedAt = "2026-11-25T09:00:02.123Z";
  await finish("initial", "c", completedAt);
  assert.equal(order.reactionQuotaAnchorAt, completedAt);
  assert.equal(statements.at(-1), "COMMIT");
  const summary = getCustomerReactionSummary(order, Date.parse(completedAt));
  assert.equal(summary.used, 3);
  assert.equal(summary.resetsAt, "2026-11-26T09:00:02.123Z");
  await finish("initial", "c", "2026-11-25T09:30:00.000Z");
  assert.equal(order.reactionQuotaAnchorAt, completedAt);
});
