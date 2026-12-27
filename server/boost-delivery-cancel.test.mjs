import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { BOOST_DELIVERY_CANCEL_SAVE_SQL, cancelledBoostDelivery } from "./boost-delivery-cancel.mjs";
import { getAutoReplaceIndices } from "./order-auto-replace.mjs";

const source = fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
const ast = ts.createSourceFile("index.mjs", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const fn = name => ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(ast);
const cancelRoute = ast.statements.find(node => ts.isExpressionStatement(node) && ts.isCallExpression(node.expression)
  && node.expression.expression.getText(ast) === "app.post" && node.expression.arguments[0]?.text === "/api/dcord/boost-orders/:uniqid/cancel").getText(ast);

function fixture(status, { active = false, pending = false, boostProvider } = {}) {
  let stored = { uniqid: "order", provider: "dcord", boostProvider, status, amount: 4, added: 0, dcordResults: [
    pending ? { status: "verifying", transportUncertain: true,
      ...(boostProvider === "boostspanel" ? {} : { dcordTaskId: "accepted", taskPending: true }) } : { status: "error" }, { status: "queued" }
  ] };
  const returned = [], timers = new Map([["order", setTimeout(() => assert.fail("Cancelled retry timer fired"), 60000)]]);
  let handler;
  const scope = { cancelledBoostDelivery, clearTimeout, requireSession() {}, withOrderReplacementLock: async (_pool, _id, work) => work(),
    app: { post: (_path, _auth, callback) => { handler = callback; } },
    pool: { query: async (sql, args) => {
      if (sql.startsWith("UPDATE")) stored = { ...stored, ...JSON.parse(args[1]) };
      return { rows: [{ payload: structuredClone(stored) }] };
    } },
    dcordOrderCancelledJobs: new Set(), dcordOrderProcessingJobs: new Set(active ? ["order"] : []), dcordOrderRetryTimers: timers,
    saveTrackedOrderPayload: async order => { stored = structuredClone(order); },
    revealDcordOrderTokens: async order => order, loadDcordOrderTokens: async () => ["first", "queued"],
    isUncertainDcordTransportResult: item => item.transportUncertain === true,
    returnDcordTokensToStock: async (_order, tokens, results) => { const queued = tokens.filter((_token, i) => scope.canReturnDcordTokenResult(results[i])); returned.push(...queued); return queued.length; }
  };
  vm.runInNewContext(["canReturnDcordTokenResult", "isDcordTaskPendingResult", "isDcordUnconfirmedRunningResult", "returnCancelledDcordTokens", "cancelDcordBoostOrderHandler"].map(fn).join("\n") + cancelRoute, scope);
  return { returned, scope, read: () => stored, async cancel() {
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, set() { return this; }, json(value) { this.body = value; return this; } };
    try { await handler({ params: { uniqid: "order" } }, res, error => { throw error; }); }
    finally { for (const timer of timers.values()) clearTimeout(timer); }
    return res;
  } };
}

test("cancel is separate from pause and terminates running, waiting and paused delivery idempotently", async () => {
  for (const status of ["PROCESS", "WAITING", "PAUSED", "RECOVERING"]) {
    const api = fixture(status);
    assert.equal((await api.cancel()).statusCode, 200);
    assert.equal(api.read().status, "ERROR");
    assert.equal(api.read().deliveryCancelled, true);
    assert.equal(api.read().deliveryPaused, false);
    assert.equal(api.read().nextRetryAt, null);
    assert.equal(api.scope.dcordOrderRetryTimers.size, 0);
    assert.deepEqual(api.returned, ["queued"]);
    assert.equal((await api.cancel()).statusCode, 200);
    assert.deepEqual(api.returned, ["queued"]);
    assert.deepEqual(getAutoReplaceIndices(api.read(), {}), []);
  }
});

test("cancel accepts in-flight delivery without returning submitted or uncertain accounts", async () => {
  for (const active of [false, true]) {
    const api = fixture("PROCESS", { active, pending: true });
    assert.equal((await api.cancel()).statusCode, 200);
    assert.equal(api.read().status, "ERROR");
    assert.equal(api.read().dcordResults[0].dcordTaskId, "accepted");
    assert.equal(api.read().dcordResults[0].transportUncertain, true);
    assert.deepEqual(api.returned, []);
  }
});

test("cancelling BoostsPanel returns queued stock and keeps an uncertain account assigned", async () => {
  const api = fixture("WAITING", { pending: true, boostProvider: "boostspanel" });
  assert.equal((await api.cancel()).statusCode, 200);
  assert.deepEqual(api.returned, ["queued"]);
  assert.equal(api.read().dcordResults[0].transportUncertain, true);
  assert.equal(api.read().dcordResults[0].returnedToStock, undefined);
  assert.equal(api.read().dcordResults[1].status, "returned");
});

test("cancelled delivery cannot be resumed after a server restart", async () => {
  const scope = { pool: { query: async () => ({ rows: [{ payload: cancelledBoostDelivery({ uniqid: "order", provider: "dcord", dcordResults: [{ status: "queued" }] }) }] }) } };
  vm.runInNewContext(fn("resumeDcordBoostOrderHandler"), scope);
  const res = { status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  await scope.resumeDcordBoostOrderHandler({ params: { uniqid: "order" } }, res, error => { throw error; });
  assert.equal(res.statusCode, 409);
});

const pgRuntime = new URL("../output/category-transfer-test/node_modules/@electric-sql/pglite/dist/index.js", import.meta.url);
test("late task results cannot overwrite cancellation or restart automatic delivery", { skip: !fs.existsSync(pgRuntime) }, async () => {
  const { PGlite } = await import(pgRuntime.href);
  const db = new PGlite();
  try {
    await db.exec("CREATE TABLE tracked_orders (uniqid text PRIMARY KEY, payload jsonb, created_at timestamptz, updated_at timestamptz)");
    const scope = { pool: db, CUSTOMER_REACTION_SAVE_FIELDS_SQL: "'{}'::jsonb", BOOST_DELIVERY_CANCEL_SAVE_SQL };
    vm.runInNewContext(fn("saveTrackedOrderPayload"), scope);
    const original = { uniqid: "order", provider: "dcord", amount: 2, status: "PROCESS", dcordResults: [{ status: "joining" }] };
    await scope.saveTrackedOrderPayload(cancelledBoostDelivery(original));
    const late = { ...original, status: "COMPLETED", added: 2, dcordResults: [{ status: "joined + boosted", boostCount: 2, dcordTaskId: "saved-job" }] };
    await scope.saveTrackedOrderPayload(late);
    const saved = (await db.query("SELECT payload FROM tracked_orders")).rows[0].payload;
    assert.equal(saved.status, "ERROR");
    assert.equal(saved.deliveryCancelled, true);
    assert.equal(saved.autoReplaceStopped, "delivery_cancelled");
    assert.equal(saved.nextRetryAt, null);
    assert.equal(saved.added, 2);
    assert.equal(saved.dcordResults[0].dcordTaskId, "saved-job");
  } finally { await db.close(); }
});
