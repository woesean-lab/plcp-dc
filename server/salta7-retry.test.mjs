import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { canRetrySalta7BoostResult } from "../shared/boost-token-retry.mjs";
import { withOrderReplacementLock } from "./order-auto-replace.mjs";

const source = fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
const ast = ts.createSourceFile("index.mjs", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const fn = name => ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(ast);
const route = ast.statements.find(node => ts.isExpressionStatement(node) && ts.isCallExpression(node.expression) && node.expression.expression.getText(ast) === "app.post" && node.expression.arguments[0]?.text === "/api/dcord/boost-orders/:uniqid/retry-token").getText(ast);
const failed = { token: "[hidden]", status: "error", joinStatus: "failed", boostStatus: "failed", slots: 0, boostCount: 0, boost: false, boosted: false, dcordTaskId: "finished-job", dcordTaskStatus: "failed", boostMessage: "Salta7: solver down.", usedTokenId: "existing-usage", dcordAcceptedMs: 12, totalMs: 999, submittedTokenPreview: "…AB12" };

function fixture(patch = {}, resultPatch = {}) {
  let stored = { uniqid: "order", provider: "dcord", boostProvider: "salta7", boostStockPool: "regular", status: "PARTIAL", serverInvite: "invite", amount: 6, added: 2, autoReplace: true, autoReplaceRounds: 2, dcordResults: [{ status: "joined + boosted", boosted: true, boostCount: 2 }, { ...failed, ...resultPatch }, { ...failed }], ...patch };
  const tokens = ["successful-account", "retry-account", "other-failed-account"];
  const saved = [], processing = [], rotating = [];
  let handler, locked = false;
  const requireSession = () => {};
  const pool = {
    query: async () => ({ rows: stored ? [{ payload: structuredClone(stored) }] : [] }),
    connect: async () => ({
      query: async sql => {
        if (sql.includes("pg_try_advisory_lock")) { const acquired = !locked; if (acquired) locked = true; return { rows: [{ locked: acquired }] }; }
        if (sql.includes("pg_advisory_unlock")) locked = false;
        return { rows: [] };
      }, release() {}
    })
  };
  const scope = { pool, requireSession, withOrderReplacementLock, canRetrySalta7BoostResult,
    app: { post: (_path, auth, action) => { assert.equal(auth, requireSession); handler = action; } },
    dcordOrderProcessingJobs: new Set(), dcordOrderPausedJobs: new Set(), dcordRejoinJobs: new Set(),
    getDcordResultBoostCount: row => Math.max(Number(row?.boostCount) || 0, Number(row?.slots) || 0, row?.boosted ? 2 : 0),
    isRunnableDcordResult: row => ["queued", "joining", "processing", "verifying", "pending"].includes(row?.status),
    isUncertainDcordTransportResult: row => row?.transportUncertain === true,
    extractDiscordInviteCode: value => value,
    loadDcordOrderTokens: async () => tokens,
    loadSalta7ApiKey: async () => "test-key",
    redactToken: () => "[hidden]",
    rotatingBoostStock: { retryFailed: async (...args) => rotating.push(args) },
    saveTrackedOrderPayload: async order => { saved.push(structuredClone(order)); stored = structuredClone(order); },
    processDcordBoostOrder: async (...args) => { processing.push(structuredClone(args)); },
    revealDcordOrderTokens: async order => order,
    console
  };
  vm.runInNewContext(fn("createQueuedDcordResult") + "\n" + fn("retrySalta7BoostTokenHandler") + "\n" + route, scope);
  const run = async (resultIndex = 1) => {
    const res = { statusCode: 200, status(value) { this.statusCode = value; return this; }, set() { return this; }, json(value) { this.body = value; return this; } };
    await handler({ params: { uniqid: "order" }, body: { resultIndex } }, res, error => { res.status(error.statusCode || 500).json({ message: error.message }); });
    return res;
  };
  return { run, saved, processing, rotating, tokens, scope };
}

test("retry queues exactly the assigned failed account without allocating stock or replaying the old provider job", async () => {
  const api = fixture();
  assert.equal((await api.run()).statusCode, 200);
  const order = api.saved[0], result = order.dcordResults[1];
  assert.equal(order.status, "PROCESS");
  assert.equal(order.added, 2);
  assert.equal(order.autoReplaceRounds, 2);
  assert.equal(result.status, "queued");
  assert.equal(result.retryCount, 1);
  assert.equal(result.usedTokenId, "existing-usage");
  for (const field of ["dcordTaskId", "dcordTaskStatus", "totalMs", "dcordAcceptedMs", "submittedTokenPreview"]) assert.equal(result[field], undefined);
  assert.equal(order.dcordResults[0].boostCount, 2);
  assert.equal(order.dcordResults[2].status, "error");
  assert.deepEqual(api.processing[0][1], api.tokens);
  assert.equal(api.rotating.length, 0);
  assert.equal((await api.run()).statusCode, 409, "a repeated request cannot submit the queued account twice");
  assert.equal(api.processing.length, 1);
});

test("Rotating retry rearms the same account and slot without a replacement reservation", async () => {
  const api = fixture({ boostStockPool: "rotating", rotatingDurationDays: 14 });
  assert.equal((await api.run()).statusCode, 200);
  assert.equal(api.rotating.length, 1);
  assert.equal(api.rotating[0][0].rotatingDurationDays, 14);
  assert.equal(api.rotating[0][1], "retry-account");
  assert.equal(api.rotating[0][2], 1);
});

test("retry cannot overlap a replacement or another retry across workers", async () => {
  const api = fixture();
  const results = await Promise.all([api.run(), api.run()]);
  assert.deepEqual(results.map(result => result.statusCode).sort(), [200, 409]);
  assert.equal(api.saved.length, 1);
  assert.equal(api.processing.length, 1);
});

test("retry rejects delivered, returned, uncertain and still-running accounts", async () => {
  for (const patch of [{ boostCount: 1 }, { slots: 1 }, { boost: true }, { boosted: true }, { returnedToStock: true }, { status: "returned" }, { taskPending: true }, { transportUncertain: true }, { status: "verifying" }, { dcordTaskStatus: "running" }]) {
    const api = fixture({}, patch);
    assert.equal(canRetrySalta7BoostResult({ ...failed, ...patch }), false);
    assert.equal((await api.run()).statusCode, 409);
    assert.equal(api.saved.length, 0);
    assert.equal(api.rotating.length, 0);
    assert.equal(api.processing.length, 0);
  }
});

test("retry rejects unsupported, cancelled, active, paused and invalid row requests", async () => {
  for (const [patch, expected] of [[{ boostProvider: "dcord" }, 400], [{ status: "CANCELLED" }, 409], [{ status: "PROCESS" }, 409], [{ deliveryPaused: true }, 409], [{ dcordRejoinJob: { status: "running" } }, 409]]) {
    const api = fixture(patch);
    assert.equal((await api.run()).statusCode, expected);
    assert.equal(api.saved.length, 0);
  }
  for (const index of [-1, 0.5, "1", 99]) {
    const api = fixture();
    assert.equal((await api.run(index)).statusCode, index === 99 ? 404 : 400);
    assert.equal(api.processing.length, 0);
  }
});

test("uncertain neighboring tasks and lost Rotating assignments block retry before submission", async () => {
  const pending = fixture({ dcordResults: [{ ...failed, taskPending: true }, failed, failed] });
  assert.equal((await pending.run()).statusCode, 409);
  const missing = fixture({ boostStockPool: "rotating" });
  missing.scope.rotatingBoostStock.retryFailed = async () => { throw Object.assign(new Error("Assignment changed"), { statusCode: 409 }); };
  assert.equal((await missing.run()).statusCode, 409);
  assert.equal(missing.saved.length, 0);
  assert.equal(missing.processing.length, 0);
});
