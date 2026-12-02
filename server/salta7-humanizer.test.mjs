import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createSalta7Client } from "./salta7.mjs";
import { createSalta7Humanizer } from "./salta7-humanizer.mjs";

function api(options = {}) {
  let time = 0;
  const calls = [];
  const client = createSalta7Client({ loadKey: async () => "secret-key", now: () => time, sleep: async ms => { time += ms; }, pollMs: 1, maxWaitMs: 3,
    fetch: async (url, init) => {
      calls.push({ path: url.pathname, ...init });
      if (options.fetch) return options.fetch(url, init);
      if (url.pathname === "/task/create") return Response.json({ job_id: "humanize-job" });
      if (url.pathname === "/task/status") return Response.json({ job_id: options.foreign ? "foreign-job" : "humanize-job", status: options.pending ? "running" : "completed", total: 1 });
      return Response.json({ job_id: "humanize-job", items: [{ line: "actual-token", status: options.status ?? "humanized", humanize: options.changed ?? { name: true, bio: true }, note: "private provider credentials" }] });
    }
  });
  return { client, calls };
}

test("Salta7 Humanizer sends only the selected profile fields and actual token, with no proxy or credential line", async () => {
  const service = api(), saved = [];
  const result = await service.client.humanize("private@example.com:password:actual-token:2fa", { name: "Example", bio: "Hello", proxy: "private-proxy", username: "not-supported" }, { onTaskCreated: async id => saved.push(id) });
  assert.deepEqual(JSON.parse(service.calls[0].body), { tool: "humanize", tokens: ["actual-token"], humanize: { name: "Example", bio: "Hello" } });
  assert.equal(result.state, "success");
  assert.deepEqual(result.changed, ["name", "bio"]);
  assert.deepEqual(saved, ["humanize-job"]);
  assert.ok(!JSON.stringify(service.calls).includes("private-proxy"));
  assert.ok(!JSON.stringify(service.calls).includes("password"));
  assert.ok(!JSON.stringify(result).includes("private provider"));
  assert.ok(!JSON.stringify(result).includes("actual-token"));
});

test("Humanizer partial/missing confirmations and locked/invalid accounts are reported honestly", async () => {
  const partial = await api({ changed: { name: true } }).client.humanize("actual-token", { name: "Example", bio: "Hello" });
  assert.equal(partial.state, "partial"); assert.deepEqual(partial.changed, ["name"]);
  const missing = await api({ changed: {} }).client.humanize("actual-token", { name: "Example" });
  assert.equal(missing.state, "failed");
  for (const status of ["locked", "invalid", "failed"]) {
    const result = await api({ status, changed: {} }).client.humanize("actual-token", { name: "Example" });
    assert.equal(result.state, "failed"); assert.equal(result.taskPending, false);
  }
});

test("an accepted Humanizer job is polled by its saved ID without recreating or falsely completing it", async () => {
  const waiting = api({ pending: true });
  const result = await waiting.client.humanize("actual-token", { name: "Example" });
  assert.equal(result.taskPending, true); assert.equal(result.providerTaskId, "humanize-job");
  assert.equal(waiting.calls.filter(call => call.path === "/task/create").length, 1);
  const resumed = api({ changed: { name: true } });
  assert.equal((await resumed.client.humanize("actual-token", { name: "Example" }, { existingTaskId: result.providerTaskId })).state, "success");
  assert.equal(resumed.calls.some(call => call.path === "/task/create"), false);
  const foreign = await api({ foreign: true }).client.humanize("actual-token", { name: "Example" });
  assert.equal(foreign.taskPending, true);
  const persistence = api();
  const interrupted = await persistence.client.humanize("actual-token", { name: "Example" }, { onTaskCreated: async () => { throw new Error("Database unavailable"); } });
  assert.equal(interrupted.providerTaskId, "humanize-job");
  assert.equal(interrupted.taskPending, true);
  assert.equal(persistence.calls.filter(call => call.path === "/task/create").length, 1);
});

test("ambiguous Humanizer submissions are not retried, and rejected requests redact credentials", async () => {
  const uncertain = api({ fetch: async () => { throw new Error("network"); } });
  const result = await uncertain.client.humanize("actual-token", { name: "Example" });
  assert.equal(result.transportUncertain, true); assert.equal(uncertain.calls.length, 1);
  const rejected = api({ fetch: async () => Response.json({ detail: "bad secret-key actual-token" }, { status: 403 }) });
  const failed = await rejected.client.humanize("actual-token", { name: "Example" });
  assert.equal(failed.state, "failed");
  assert.ok(!JSON.stringify(failed).includes("secret-key"));
  assert.ok(!JSON.stringify(failed).includes("actual-token"));
});

async function workers(items, limit, work) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const index = next++; await work(items[index], index); }
  }));
}
const packageRow = { payload: { enabledFields: ["username", "displayName", "avatar", "bio", "pronouns", "hypesquad"], usernames: ["never-sent"], displayNames: ["One", "Two"], avatars: [{ id: "saved-avatar" }], bios: ["Hello"], pronouns: ["they/them"], hypesquad: "balance", concurrency: 2 } };
function humanizer(client) {
  const jobs = new Map(), assets = [];
  const service = createSalta7Humanizer({ client, jobs,
    enabledFields: value => value ?? [], extractToken: value => value.includes(":") ? value.split(":")[2] : value,
    loadAvatar: async id => { assets.push(id); return id === "saved-avatar" ? "data:image/png;base64,c2FtcGxl" : null; },
    snapshot: job => structuredClone(job), concurrency: workers
  });
  return { service, jobs, assets };
}

test("production Humanizer wiring strips the optional fourth 2FA field before extracting the account token", async () => {
  const source = fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
  const ast = ts.createSourceFile("index.mjs", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const functions = ["extractDcordApiToken", "removeBoostTokenTwoFactor"].map(name =>
    ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(ast));
  const wiring = ast.statements.find(node => ts.isVariableStatement(node)
    && node.declarationList.declarations.some(declaration => declaration.name.getText(ast) === "salta7Humanizer")).getText(ast);
  const transport = api({ changed: { name: true } });
  const scope = { createSalta7Humanizer, salta7Client: transport.client, humanizerJobs: new Map(),
    normalizeHumanizerEnabledFields: value => value,
    getHumanizerJobSnapshot: job => structuredClone(job), forEachWithConcurrency: workers };
  vm.runInNewContext([...functions, wiring, "this.service = salta7Humanizer;"].join("\n"), scope);
  const tokens = ["actual-token", "mail@example.test:pass;word:actual-token", "mail@example.test:pass;word:actual-token:TWOFACTORSECRET"];
  const savedPackage = { payload: { enabledFields: ["displayName"], displayNames: ["Example"] } };
  for (const [index, token] of tokens.entries()) {
    const result = await scope.service.run("order", [token], savedPackage, `job-${index}`);
    assert.equal(result.succeeded, 1);
    assert.equal(result.status, "completed");
  }
  const requests = transport.calls.filter(call => call.path === "/task/create").map(call => JSON.parse(call.body));
  assert.equal(requests.length, tokens.length);
  for (const request of requests) {
    assert.deepEqual(request, { tool: "humanize", tokens: ["actual-token"], humanize: { name: "Example" } });
  }
  assert.ok(!JSON.stringify(transport.calls).includes("TWOFACTORSECRET"));
  assert.ok(!JSON.stringify(transport.calls).includes("pass;word"));
  assert.equal(tokens[2], "mail@example.test:pass;word:actual-token:TWOFACTORSECRET");
});

test("saved package values, avatars and HypeSquad map to Salta7; skipped Username is explicitly reported", async () => {
  const calls = [], progress = [];
  const fixture = humanizer({ humanize: async (token, fields, options) => {
    calls.push({ token, fields }); await options.onTaskCreated(`task-${calls.length}`);
    return { state: "success", changed: Object.keys(fields), taskPending: false };
  } });
  const tokens = ["email:password:first-private-token", "second-private-token"];
  const prepared = await fixture.service.prepare(packageRow, tokens);
  const result = await fixture.service.run("order", tokens, packageRow, "job", async value => progress.push(structuredClone(value)), null, prepared);
  assert.deepEqual(fixture.assets, ["saved-avatar"]);
  assert.equal(calls[0].fields.name, "One"); assert.equal(calls[1].fields.name, "Two");
  assert.equal(calls[0].fields.avatar, "data:image/png;base64,c2FtcGxl"); assert.equal(calls[0].fields.hypesquad, 3);
  assert.equal(calls[0].fields.username, undefined);
  assert.equal(result.status, "completed"); assert.equal(result.completed, 2); assert.equal(result.failed, 2);
  assert.equal(result.results[0].state, "partial");
  assert.match(result.results[0].error, /Username skipped/);
  assert.ok(result.results[0].changed.includes("Display name"));
  assert.ok(!JSON.stringify(result).includes("private-token"));
  assert.ok(!JSON.stringify(progress).includes("password"));
  assert.ok(progress.some(job => job.results[0].providerTaskId));
});

test("empty, username-only, oversized and missing-avatar packages fail before any provider task", async () => {
  let calls = 0;
  const fixture = humanizer({ humanize: async () => { calls++; } });
  for (const payload of [{ enabledFields: [] }, { enabledFields: ["username"], usernames: ["name"] }, { enabledFields: ["displayName"], displayNames: ["x".repeat(33)] }, { enabledFields: ["avatar"], avatars: [{ id: "missing" }] }]) {
    await assert.rejects(fixture.service.prepare({ payload }, ["token"]), error => error.statusCode === 400);
  }
  assert.equal(calls, 0);
});

test("recovery only reads accepted Humanizer jobs and does not resubmit interrupted accounts", async () => {
  const packageData = { payload: { enabledFields: ["bio"], bios: ["Hello"] } };
  const first = humanizer({ humanize: async (_token, _fields, options) => { await options.onTaskCreated("accepted"); return { state: "pending", changed: [], taskPending: true, providerTaskId: "accepted" }; } });
  const previous = await first.service.run("order", ["private-token"], packageData, "job");
  const calls = [];
  const resumed = humanizer({ humanize: async (_token, _fields, options) => { calls.push(options.existingTaskId); return { state: "success", changed: ["bio"], taskPending: false }; } });
  const complete = await resumed.service.run("order", ["private-token"], { payload: {} }, "job", null, previous);
  assert.deepEqual(calls, ["accepted"]); assert.equal(complete.status, "completed");
  for (const submitted of [false, true]) {
    const interrupted = structuredClone(previous); delete interrupted.results[0].providerTaskId; delete interrupted.results[0].taskPending;
    if (submitted) interrupted.results[0].submissionStartedAt = "2026-12-02T12:00:00Z"; else delete interrupted.results[0].submissionStartedAt;
    const service = humanizer({ humanize: async () => assert.fail("Interrupted rows must not be submitted automatically") });
    const result = await service.service.run("order", ["private-token"], packageData, "job", null, interrupted);
    assert.equal(result.results[0].state, "pending");
    assert.equal(result.results[0].transportUncertain, true);
  }
});

test("Salta7 profile updates respect the saved package concurrency", async () => {
  let running = 0, maximum = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  const fixture = humanizer({ humanize: async (_token, _fields, options) => {
    running++; maximum = Math.max(maximum, running); await options.onTaskCreated("task"); await gate; running--;
    return { state: "success", changed: ["bio"], taskPending: false };
  } });
  const run = fixture.service.run("order", ["one", "two", "three", "four"], { payload: { enabledFields: ["bio"], bios: ["Hello"], concurrency: 2 } }, "job");
  await new Promise(setImmediate); assert.equal(maximum, 2); release();
  assert.equal((await run).succeeded, 4);
  assert.equal(maximum, 2);
});
