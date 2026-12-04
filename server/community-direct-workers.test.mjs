import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { runCommunityDirectWorkers } from "./community-direct-workers.mjs";
import { createDirectConcurrencyHandler } from "./community-direct-concurrency.mjs";
import { directJoinConcurrency, parseDirectJoinConcurrency } from "../shared/community-direct-concurrency.mjs";

async function until(check) {
  for (let turn = 0; turn < 100; turn++) { if (check()) return; await new Promise(resolve => setImmediate(resolve)); }
  assert.fail("Expected worker progress did not arrive");
}
function fixture(count, initialLimit) {
  let active = 0, maximum = 0;
  const state = { enabled: true, limit: initialLimit }, started = [], releases = new Map(), ticks = [];
  const done = runCommunityDirectWorkers({ count, control: async () => ({ active: state.enabled, concurrency: state.limit }),
    sleep: () => new Promise(resolve => ticks.push(resolve)), run: index => {
      started.push(index); active++; maximum = Math.max(maximum, active);
      return new Promise(resolve => releases.set(index, resolve));
    } });
  return { state, started, done, ticks, get active() { return active; }, get maximum() { return maximum; },
    finish(index, result = true) { const resolve = releases.get(index); assert.ok(resolve); releases.delete(index); active--; resolve(result); },
    finishActive() { for (const index of releases.keys()) this.finish(index); } };
}

test("Directly fills 5 threads and refills a freed slot without any delay or batch barrier", async () => {
  const f = fixture(8, 5); await until(() => f.started.length === 5);
  assert.equal(f.active, 5); f.finish(2); await until(() => f.started.length === 6);
  assert.equal(f.active, 5); f.finish(3); await until(() => f.started.length === 7);
  f.finish(4); await until(() => f.started.length === 8);
  f.finishActive(); assert.equal(await f.done, true); assert.equal(f.maximum, 5);
  assert.deepEqual(f.started, [0, 1, 2, 3, 4, 5, 6, 7]);
});

test("legacy Directly orders default to one thread with immediate next-job dispatch", async () => {
  const f = fixture(3, undefined); await until(() => f.started.length === 1);
  f.finish(0); await until(() => f.started.length === 2);
  f.finish(1); await until(() => f.started.length === 3);
  f.finish(2); assert.equal(await f.done, true); assert.equal(f.maximum, 1);
});

test("raising the live limit fills new threads; lowering it drains in-flight jobs before launching more", async () => {
  const f = fixture(7, 2); await until(() => f.started.length === 2);
  f.state.limit = 5; f.ticks.at(-1)(); await until(() => f.started.length === 5);
  f.state.limit = 1;
  for (const index of [0, 1, 2, 3]) { f.finish(index); await new Promise(resolve => setImmediate(resolve)); assert.equal(f.started.length, 5); }
  f.finish(4); await until(() => f.started.length === 6); assert.equal(f.active, 1);
  f.finish(5); await until(() => f.started.length === 7); f.finish(6);
  assert.equal(await f.done, true); assert.equal(f.maximum, 5);
});

test("pause/cancel and provider deferral stop new submissions while draining accepted work", async () => {
  for (const deferred of [false, true]) {
    const f = fixture(9, 3); await until(() => f.started.length === 3);
    if (!deferred) f.state.enabled = false;
    f.finish(0, !deferred); await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.started.length, 3); f.finishActive(); assert.equal(await f.done, false);
  }
});

test("thread counts are strict integers from 1 to 5", () => {
  assert.equal(parseDirectJoinConcurrency(undefined), 1);
  for (const value of [1, 4, 5]) assert.equal(parseDirectJoinConcurrency(value), value);
  for (const value of [0, 6, -1, 1.5, "5", null, NaN]) assert.equal(parseDirectJoinConcurrency(value), null);
  assert.equal(directJoinConcurrency(500), 1);
});

test("thread update is atomic, Directly-only, bounded, and public output goes through the existing sanitizer", async () => {
  for (const method of ["directly", "create_invite", "experimental_join"]) {
    let order = { provider: "community", joinMethod: method, status: "PROCESS", directJoinConcurrency: 1, directJoinProvider: "dcord", secret: "private", communityResults: [{ taskId: "retained" }] };
    const calls = [];
    const query = async (sql, args) => {
      calls.push(sql);
      if (sql.startsWith("SELECT")) return { rows: [{ payload: structuredClone(order) }] };
      if (sql.startsWith("UPDATE")) { order = { ...order, directJoinConcurrency: args[1] }; return { rows: [{ payload: structuredClone(order) }] }; }
      return { rows: [] };
    };
    const handler = createDirectConcurrencyHandler({ pool: { connect: async () => ({ query, release() {} }) }, sanitize: value => ({ directJoinConcurrency: value.directJoinConcurrency }) });
    const response = () => ({ code: 200, status(value) { this.code = value; return this; }, json(value) { this.body = value; return this; }, set() { return this; } });
    const res = response(); await handler({ params: { uniqid: "order" }, body: { directJoinConcurrency: 5 } }, res, error => { throw error; });
    assert.equal(res.code, method === "directly" ? 200 : 409);
    if (method === "directly") {
      assert.deepEqual(res.body, { directJoinConcurrency: 5 }); assert.equal(order.directJoinProvider, "dcord");
      assert.equal(order.communityResults[0].taskId, "retained"); assert.equal(order.secret, "private"); assert.ok(calls.includes("COMMIT"));
    } else assert.ok(!calls.some(sql => sql.startsWith("UPDATE")));
    for (const value of [undefined, 0, 6, 1.2, "4"]) {
      const before = calls.length; const invalid = response();
      await handler({ params: { uniqid: "order" }, body: { directJoinConcurrency: value } }, invalid, error => { throw error; });
      assert.equal(invalid.code, 400); assert.equal(calls.length, before);
    }
  }
});

const source = fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
const ast = ts.createSourceFile("index.mjs", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const code = name => ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(ast);
function productionFixture(method = "directly", threads = 3) {
  let order = { uniqid: "order", provider: "community", joinMethod: method, directJoinConcurrency: threads, delay: 300, amount: 3, added: 0, status: "PROCESS",
    nextMemberAt: method === "directly" ? "2099-01-01T00:00:00Z" : null,
    communityResults: [0, 1, 2].map(index => ({ discordUserId: `member-${index}`, state: "queued" })) };
  const members = order.communityResults.map(result => ({ discord_user_id: result.discordUserId }));
  const started = [], releases = new Map(), stock = [];
  let tail = Promise.resolve(), waits = 0;
  const query = async (sql, args = []) => {
    if (sql.startsWith("SELECT payload FROM")) return { rows: [{ payload: structuredClone(order) }], rowCount: 1 };
    if (sql.startsWith("SELECT payload->>")) return { rows: [{ status: order.status, direct_join_concurrency: String(order.directJoinConcurrency), delay: "0", speed_profile: "custom", added: order.added }], rowCount: 1 };
    if (sql.includes("SET payload = $2::jsonb")) order = JSON.parse(args[1]);
    if (sql.includes("UPDATE community_oauth_joins")) stock.push(args);
    return { rows: [], rowCount: 1 };
  };
  const invoke = member => { const id = typeof member === "string" ? member : member.discord_user_id; started.push(id); return new Promise((resolve, reject) => releases.set(id, { resolve, reject })); };
  const scope = { Error, directJoinConcurrency, runCommunityDirectWorkers, getCommunityOrderJoinMethod: () => method,
    normalizeCommunitySpeedProfile: () => "custom", getCommunitySpeedDelay: () => { waits++; return 0; },
    pool: { query, connect: async () => {
      let release; const previous = tail; tail = new Promise(resolve => { release = resolve; }); await previous;
      return { query, release };
    } }, createCommunityBotInvite: () => null, checkCommunityBotDirectGuildAccess: async () => ({ accessible: true }),
    joinCommunityDirectly: async (_config, _invite, member) => invoke(member), loadCommunityAccessToken: async () => "access",
    addCommunityGuildMember: async (_config, id) => { await invoke(id); return { response: { status: 201 }, payload: {} }; },
    isCommunityMembershipScreeningResponse: () => false, communityJoinMethodUsesAccountToken: () => true,
    isCommunityAccountTokenInvalid: error => error.accountTokenInvalid === true,
    communityMemberPresenceCache: new Map(), updateCommunityMemberServerMembershipCache() {} };
  vm.runInNewContext(`${code("resetCommunityResultVerification")}\n${code("runCommunityOrder")};this.run=runCommunityOrder;`, scope);
  const done = scope.run(structuredClone(order), members, { guildId: "guild" });
  return { done, started, releases, stock, get order() { return order; }, get waits() { return waits; } };
}

test("the real delivery worker runs Directly in parallel with no delay and retains every result and live thread edit", async () => {
  const f = productionFixture(); await until(() => f.started.length === 3);
  f.order.directJoinConcurrency = 2;
  f.releases.get("member-1").resolve({ alreadyMember: false }); await until(() => f.order.added === 1);
  assert.equal(f.order.status, "PROCESS");
  f.releases.get("member-0").resolve({ alreadyMember: false });
  f.releases.get("member-2").reject(Object.assign(new Error("Invalid account token"), { accountTokenInvalid: true }));
  await f.done;
  assert.equal(f.order.added, 2); assert.equal(f.order.status, "PARTIAL"); assert.equal(f.order.directJoinConcurrency, 2);
  assert.deepEqual(f.order.communityResults.map(result => result.state), ["joined", "joined", "failed"]);
  assert.equal(f.order.delay, 0); assert.equal(f.order.nextMemberAt, null); assert.equal(f.waits, 0);
});

test("a deferred parallel task cannot erase a sibling that already joined or finalize a paused order", async () => {
  const f = productionFixture(); await until(() => f.started.length === 3);
  f.releases.get("member-1").resolve({ alreadyMember: false }); await until(() => f.order.added === 1);
  f.releases.get("member-0").reject(Object.assign(new Error("Waiting for accepted task"), { directJoinDeferred: true }));
  await until(() => f.order.status === "PAUSED");
  assert.equal(f.order.communityResults[1].state, "joined");
  f.releases.get("member-2").resolve({ alreadyMember: false }); await f.done;
  assert.equal(f.order.status, "PAUSED"); assert.equal(f.order.added, 2);
  assert.deepEqual(f.order.communityResults.map(result => result.state), ["queued", "joined", "joined"]);
  assert.ok(!f.stock.some(args => args[0] === "member-0"));
});

test("bot-based delivery remains sequential and still executes the existing delay path", async () => {
  const f = productionFixture("create_invite", 5); await until(() => f.started.length === 1);
  f.releases.get("member-0").resolve(); await until(() => f.started.length === 2);
  f.releases.get("member-1").resolve(); await until(() => f.started.length === 3);
  f.releases.get("member-2").resolve(); await f.done;
  assert.equal(f.order.status, "COMPLETED"); assert.equal(f.waits, 2);
});
