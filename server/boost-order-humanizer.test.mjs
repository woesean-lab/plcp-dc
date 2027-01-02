import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { usesSalta7BoostHumanizer } from "../shared/boost-providers.mjs";

const source = fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
const ast = ts.createSourceFile("index.mjs", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const fn = name => ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(ast);
const route = ast.statements.find(node => ts.isExpressionStatement(node) && ts.isCallExpression(node.expression) && node.expression.expression.getText(ast) === "app.post" && node.expression.arguments[0]?.text === "/api/dcord/boost-orders/:uniqid/humanize").getText(ast);

function fixture(boostProvider = "salta7", options = {}) {
  let stored = { uniqid: "order", provider: "dcord", boostProvider, status: "COMPLETED", dcordResults: [], ...options.order }, sequence = 0;
  const calls = [], jobs = new Map(), requireSession = () => {};
  let handler;
  const scope = { requireSession, usesSalta7BoostHumanizer, crypto: { randomUUID: () => `job-${++sequence}` }, humanizerJobs: jobs,
    app: { post: (_path, auth, action) => { assert.equal(auth, requireSession); handler = action; } },
    pool: { query: async (sql, args) => {
      if (sql.startsWith("SELECT payload")) return { rows: [{ payload: structuredClone(stored) }] };
      if (sql.includes("FROM humanizer_packages")) { calls.push(["package", args[0]]); return { rows: [{ id: "package", name: "Saved package", payload: {} }] }; }
      if (sql.includes("NOT IN ('running', 'queued')")) {
        if (["running", "queued"].includes(stored.humanizerStatus)) return { rows: [] };
        if (args[2] && stored.humanizerJobId !== args[2]) return { rows: [] };
        stored = { ...stored, ...JSON.parse(args[1]) }; return { rows: [{ payload: structuredClone(stored) }] };
      }
      return { rows: [] };
    } },
    loadDcordOrderTokens: async () => options.tokens ?? ["one", "two"],
    loadDcordOrderProxies: async () => { calls.push("load-proxies"); if (usesSalta7BoostHumanizer(boostProvider)) assert.fail("Salta7 Humanizer must not read delivery proxies"); return options.proxies ?? ["proxy-one", "proxy-two"]; },
    extractDcordApiToken: value => value,
    normalizeDiscordOnlinerProxyUrl: value => value,
    loadSalta7ApiKey: async () => { calls.push("load-salta-key"); },
    salta7Humanizer: { prepare: async (...args) => { calls.push(["prepare", ...args]); return { prepared: true }; },
      prepareRetry: async (...args) => { calls.push(["prepare-retry", ...args]); return { prepared: true, retainedResults: ["saved-success", null] }; } },
    runSalta7BoostHumanizer: async (...args) => { calls.push(["salta7", ...args]); jobs.set(args[3], { id: args[3], total: 2, status: "running" }); },
    runDcordOrderHumanizer: async (...args) => { calls.push(["dcord", ...args]); return new Promise(() => {}); },
    getHumanizerJobSnapshot: job => job ?? null,
    revealDcordOrderTokens: async order => order,
    saveTrackedOrderPayload: async order => { stored = structuredClone(order); },
    console
  };
  vm.runInNewContext(route, scope);
  const run = async (body = { packageId: "package" }) => {
    const res = { statusCode: 200, status(value) { this.statusCode = value; return this; }, set() { return this; }, json(value) { this.body = value; return this; } };
    await handler({ params: { uniqid: "order" }, body }, res, error => { res.status(error.statusCode || 500).json({ message: error.message }); });
    return res;
  };
  return { run, calls, scope };
}

test("Humanize all on a Salta7 order uses its saved package and assigned accounts without loading proxies", async () => {
  const api = fixture();
  const res = await api.run();
  assert.equal(res.statusCode, 202); assert.equal(res.body.job.total, 2);
  const call = api.calls.find(value => value[0] === "salta7");
  assert.deepEqual(Array.from(call[2]), ["one", "two"]);
  assert.equal(call[3].id, "package");
  assert.equal(api.calls.includes("load-proxies"), false);
  assert.equal(api.calls.some(value => value[0] === "dcord"), false);
  assert.equal(res.body.order.humanizerStatus, "running");
  assert.equal(res.body.order.humanizerJob, null);
});

test("legacy and explicit Dcord orders retain their assigned proxy Humanizer path", async () => {
  for (const provider of [undefined, "dcord"]) {
    const api = fixture("dcord", { order: { boostProvider: provider } });
    const result = await api.run();
    assert.equal(result.statusCode, 202, result.body?.message);
    assert.ok(api.calls.includes("load-proxies"));
    const call = api.calls.find(value => value[0] === "dcord");
    assert.deepEqual(Array.from(call[3]), ["proxy-one", "proxy-two"]);
    assert.equal(api.calls.some(value => value[0] === "salta7"), false);
  }
  const missing = fixture("dcord", { proxies: [] });
  assert.equal((await missing.run()).statusCode, 409);
});

test("BoostsPanel Humanize all and Retry failed use Salta7 Humanizer without changing delivery provider", async () => {
  const fresh = fixture("boostspanel");
  const started = await fresh.run();
  assert.equal(started.statusCode, 202);
  assert.equal(started.body.order.boostProvider, "boostspanel");
  assert.equal(started.body.order.status, "COMPLETED");
  assert.ok(fresh.calls.includes("load-salta-key"));
  assert.ok(fresh.calls.some(value => value[0] === "salta7"));

  const job = { id: "previous", results: [{ state: "success" }, { state: "failed" }] };
  const retry = fixture("boostspanel", { order: { humanizerJob: job, humanizerJobId: job.id, humanizerPackageId: "package" } });
  assert.equal((await retry.run({ retryFailed: true, jobId: job.id })).statusCode, 202);
  assert.deepEqual(retry.calls.find(value => value[0] === "prepare-retry")[3], job);

  const uncertain = fixture("boostspanel", { order: { humanizerJob: { results: [{ transportUncertain: true }] } } });
  assert.equal((await uncertain.run()).statusCode, 409);
  assert.equal(uncertain.calls.length, 0);
});

test("concurrent Salta7 Humanize all submissions claim the order once", async () => {
  const api = fixture();
  const results = await Promise.all([api.run(), api.run()]);
  assert.deepEqual(results.map(result => result.statusCode).sort(), [202, 409]);
  assert.equal(api.calls.filter(value => value[0] === "salta7").length, 1);
});

test("pending or uncertain Humanizer tasks block fresh submissions and bad packages fail before claiming", async () => {
  for (const order of [{ humanizerStatus: "running" }, { status: "HUMANIZING" }, { humanizerStatus: "failed", humanizerJob: { results: [{ taskPending: true }] } }, { humanizerStatus: "failed", humanizerJob: { results: [{ transportUncertain: true }] } }]) {
    const api = fixture("salta7", { order });
    assert.equal((await api.run()).statusCode, 409);
    assert.equal(api.calls.length, 0);
  }
  const invalid = fixture();
  invalid.scope.salta7Humanizer.prepare = async () => { throw Object.assign(new Error("Unsupported package"), { statusCode: 400 }); };
  assert.equal((await invalid.run()).statusCode, 400);
  assert.equal(invalid.calls.some(value => value[0] === "salta7"), false);
});

test("Retry failed uses the saved package and result snapshot, and claims concurrent or stale requests once", async () => {
  const order = { humanizerPackageId: "saved-package", humanizerStatus: "partial", humanizerJobId: "previous", humanizerJob: { id: "previous", results: [{ state: "success" }, { state: "failed" }] } };
  const body = { retryFailed: true, jobId: "previous", packageId: "must-not-replace-saved-package" };
  const api = fixture("salta7", { order });
  const results = await Promise.all([api.run(body), api.run(body)]);
  assert.deepEqual(results.map(result => result.statusCode).sort(), [202, 409]);
  assert.equal(api.calls.filter(value => value[0] === "salta7").length, 1);
  const preparation = api.calls.find(value => value[0] === "prepare-retry");
  assert.deepEqual(preparation[3], order.humanizerJob);
  const call = api.calls.find(value => value[0] === "salta7");
  assert.deepEqual(call[6].retainedResults, ["saved-success", null]);
  assert.ok(!api.calls.includes("load-proxies"));
  assert.equal(api.calls.find(value => value[0] === "package")[1], "saved-package");
  assert.equal(api.calls.some(value => value[0] === "prepare"), false);
  const stale = fixture("salta7", { order });
  assert.equal((await stale.run({ retryFailed: true, jobId: "older" })).statusCode, 409);
  assert.equal(stale.calls.length, 0);
  assert.equal((await stale.run({ retryFailed: true })).statusCode, 400);
  const invalid = fixture("salta7", { order });
  invalid.scope.salta7Humanizer.prepareRetry = async () => { throw Object.assign(new Error("No failed accounts"), { statusCode: 409 }); };
  assert.equal((await invalid.run(body)).statusCode, 409);
  assert.equal(invalid.calls.some(value => value[0] === "salta7"), false);
  const changedDuringPreparation = fixture("salta7", { order });
  const originalQuery = changedDuringPreparation.scope.pool.query;
  changedDuringPreparation.scope.pool.query = (sql, args) => sql.includes("NOT IN ('running', 'queued')")
    ? Promise.resolve({ rows: [] }) : originalQuery(sql, args);
  assert.equal((await changedDuringPreparation.run(body)).statusCode, 409);
  assert.equal(changedDuringPreparation.calls.some(value => value[0] === "salta7"), false);
});

test("provider dispatcher selects Salta7 Humanizer before inspecting any local proxy", async () => {
  const calls = [];
  const scope = { runSalta7BoostHumanizer: async (...args) => { calls.push(args); return { status: "completed" }; } };
  vm.runInNewContext(fn("runDcordOrderHumanizer") + ";this.run=runDcordOrderHumanizer;", scope);
  const result = await scope.run("order", ["token"], [], { id: "package" }, "job", null, "salta7");
  assert.equal(result.status, "completed"); assert.equal(calls[0][3], "job");
});

test("saved Salta7 progress is fenced by job ID, and recovered Humanizer work starts boosts only after completion", async () => {
  for (const [status, resume, providerJobId, expected] of [["running", true, "job", 0], ["completed", false, "job", 0], ["completed", true, "job", 1], ["completed", true, "newer-job", 0]]) {
    let stored = { uniqid: "order", status: "HUMANIZING", humanizerJobId: providerJobId, serverInvite: "invite" };
    const delivered = [];
    const scope = {
      pool: { query: async (sql, args) => {
        if (stored.humanizerJobId !== args[2] || (sql.includes("payload->>'status' = 'HUMANIZING'") && stored.status !== "HUMANIZING")) return { rows: [], rowCount: 0 };
        stored = { ...stored, ...JSON.parse(args[1]) }; return { rows: [{ payload: structuredClone(stored) }], rowCount: 1 };
      } },
      salta7Humanizer: { run: async (_order, _tokens, _package, _job, progress) => {
        await progress({ id: "job", status: "running", completed: 0 });
        return { id: "job", status, total: 2, failed: 0, succeeded: status === "completed" ? 2 : 0 };
      } },
      extractDiscordInviteCode: value => value,
      processDcordBoostOrder: async (...args) => { delivered.push(args); }, console
    };
    vm.runInNewContext(fn("runSalta7BoostHumanizer") + ";this.run=runSalta7BoostHumanizer;", scope);
    if (providerJobId !== "job") await assert.rejects(scope.run("order", ["one", "two"], { id: "package" }, "job", null, null, resume), /no longer owns/);
    else await scope.run("order", ["one", "two"], { id: "package" }, "job", null, null, resume);
    assert.equal(delivered.length, expected);
    if (expected) assert.equal(delivered[0][0].status, "PROCESS");
    if (status === "running" || providerJobId !== "job") assert.equal(stored.status, "HUMANIZING");
  }
});

test("recovery only resumes stale saved Salta7 jobs with intact assignments, even if a package was removed", async () => {
  const old = new Date(Date.now() - 100_000).toISOString(), calls = [];
  const orders = [
    { uniqid: "stale", boostProvider: "salta7", humanizerJobId: "stale-job", humanizerPackageId: "deleted", humanizerJob: { updatedAt: old, results: [{ providerTaskId: "accepted" }] } },
    { uniqid: "panel", boostProvider: "boostspanel", humanizerJobId: "panel-job", humanizerJob: { updatedAt: old, results: [{ providerTaskId: "panel-task" }] } },
    { uniqid: "fresh", humanizerJobId: "fresh-job", humanizerJob: { updatedAt: new Date().toISOString(), results: [{}] } },
    { uniqid: "active", humanizerJobId: "active-job", humanizerJob: { updatedAt: old, results: [{}] } },
    { uniqid: "missing", humanizerJobId: "missing-job", humanizerJob: { updatedAt: old, results: [{}, {}] } }
  ];
  const scope = { pool: { query: async sql => {
    if (!sql.includes("FROM tracked_orders")) return { rows: [] };
    assert.match(sql, /IN \('salta7', 'boostspanel'\)/);
    return { rows: orders.map(payload => ({ payload })) };
  } },
    salta7Humanizer: { isRunning: id => id === "active-job" },
    loadDcordOrderTokens: async () => ["one"],
    runSalta7BoostHumanizer: async (...args) => { calls.push(args); }, console
  };
  vm.runInNewContext(fn("recoverSalta7BoostHumanizers") + ";this.recover=recoverSalta7BoostHumanizers;", scope);
  await scope.recover();
  assert.equal(calls.length, 2);
  assert.equal(calls[0][0], "stale");
  assert.equal(calls[0][4].results[0].providerTaskId, "accepted");
  assert.equal(calls[0][6], true);
  assert.equal(calls[1][0], "panel");
  assert.equal(calls[1][4].results[0].providerTaskId, "panel-task");
  assert.equal(calls[1][6], false);
});
