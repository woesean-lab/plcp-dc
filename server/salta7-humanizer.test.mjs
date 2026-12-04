import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createSalta7Client, extractSalta7AccountToken, extractLegacySalta7AccountToken } from "./salta7.mjs";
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

test("semicolon credential exports select the Discord token rather than their optional 2FA field", async () => {
  for (const line of ["mail@example.test;private-password:actual-token", "mail@example.test;private-password:actual-token:PRIVATE2FA", "recovered|mail@example.test;private-password:actual-token:PRIVATE2FA"]) {
    assert.equal(extractSalta7AccountToken(line), "actual-token");
    const service = api({ changed: { name: true } });
    assert.equal((await service.client.humanize(line, { name: "Example" })).state, "success");
    assert.deepEqual(JSON.parse(service.calls[0].body).tokens, ["actual-token"]);
    assert.doesNotMatch(JSON.stringify(service.calls), /private-password|PRIVATE2FA|recovered\|/);
  }
});

test("documented Humanizer request carries the actual token even when a password contains extra colons", async () => {
  const actualToken = `${Buffer.from("123456789012345678").toString("base64url")}.Ab12_-.${"x".repeat(36)}`;
  const lines = [
    `private@example.test;first-password:second-password:${actualToken}:PRIVATE2FASECRET`,
    `recovered|private@example.test;first:second:third:${actualToken}:PRIVATE2FASECRET`,
    `private@example.test:first:second:${actualToken}:PRIVATE2FASECRET`,
    `private@example.test;first:second:${actualToken}`,
    actualToken
  ];
  for (const line of lines) {
    assert.equal(extractSalta7AccountToken(line), actualToken);
    const requests = [];
    const service = api({ fetch: async (url, init) => {
      if (url.pathname === "/task/create") {
        const body = JSON.parse(init.body); requests.push(body);
        // Match the provider's rejection when the password/2FA field is sent.
        if (body.tokens[0] !== actualToken) return Response.json({ detail: "No valid tokens found. Paste your tokens, one per line." }, { status: 400 });
        return Response.json({ job_id: "format-job" });
      }
      if (url.pathname === "/task/status") return Response.json({ job_id: "format-job", status: "completed", total: 1 });
      return Response.json({ job_id: "format-job", items: [{ line: actualToken, status: "humanized", humanize: { name: true } }] });
    } });
    const result = await service.client.humanize(extractSalta7AccountToken(line), { name: "Example" });
    assert.equal(result.state, "success");
    assert.deepEqual(requests, [{ tool: "humanize", tokens: [actualToken], humanize: { name: "Example" } }]);
    assert.doesNotMatch(JSON.stringify(service.calls), /first-password|second-password|PRIVATE2FASECRET|private@example/);
  }
  const otherToken = `${Buffer.from("987654321098765432").toString("base64url")}.Cd34_-.${"y".repeat(36)}`;
  const ambiguous = api();
  const rejected = await ambiguous.client.humanize(`${actualToken}:${otherToken}`, { name: "Example" });
  assert.equal(rejected.state, "failed");
  assert.equal(ambiguous.calls.length, 0);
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
  const scope = { createSalta7Humanizer, extractSalta7AccountToken, extractLegacySalta7AccountToken, salta7Client: transport.client, humanizerJobs: new Map(),
    normalizeHumanizerEnabledFields: value => value,
    getHumanizerJobSnapshot: job => structuredClone(job), forEachWithConcurrency: workers };
  vm.runInNewContext([...functions, wiring, "this.service = salta7Humanizer;"].join("\n"), scope);
  const tokens = ["actual-token", "mail@example.test:pass;word:actual-token", "mail@example.test:pass;word:actual-token:TWOFACTORSECRET",
    "mail@example.test;pass;word:actual-token", "mail@example.test;pass;word:actual-token:TWOFACTORSECRET", "recovered|mail@example.test;pass:actual-token:TWOFACTORSECRET"];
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

test("Retry failed repairs legacy parser rejections without replaying accepted or uncertain jobs", async () => {
  const line = "mail@example.test;password:actual-token:TWOFACTORSECRET";
  const legacyExtractToken = value => {
    const parts = value.split(":");
    return (parts.length === 4 ? parts.slice(0, -1) : parts).at(-1);
  };
  const savedPackage = { payload: { enabledFields: ["bio"], bios: ["Hello"] } };
  const options = { jobs: new Map(), enabledFields: value => value, loadAvatar: async () => null, snapshot: value => structuredClone(value), concurrency: workers };
  const old = createSalta7Humanizer({ ...options, extractToken: legacyExtractToken,
    client: { humanize: async token => {
      assert.equal(token, "TWOFACTORSECRET");
      return { state: "failed", changed: [], error: "Salta7 rejected this task. (HTTP 400) No valid tokens found. Paste your tokens, one per line.", taskPending: false };
    } } });
  const previous = await old.run("order", [line], savedPackage, "old-job");
  const calls = [];
  const fixed = createSalta7Humanizer({ ...options, extractToken: extractSalta7AccountToken, legacyExtractToken,
    client: { humanize: async (token, _fields, control) => {
      calls.push(token); await control.onTaskCreated("new-job");
      return { state: "success", changed: ["bio"], taskPending: false };
    } } });
  const prepared = await fixed.prepareRetry(savedPackage, [line], previous);
  const retried = await fixed.run("order", [line], savedPackage, "retry-job", null, null, prepared);
  assert.equal(retried.succeeded, 1);
  assert.deepEqual(calls, ["actual-token"]);
  assert.equal(previous.results[0].state, "failed");
  for (const patch of [{ providerTaskId: "already-accepted" }, { taskPending: true }, { transportUncertain: true }, { error: "A different failure" }]) {
    const unsafe = structuredClone(previous); Object.assign(unsafe.results[0], patch);
    await assert.rejects(fixed.prepareRetry(savedPackage, [line], unsafe), error => error.statusCode === 409);
  }
  await assert.rejects(fixed.prepareRetry(savedPackage, [line.replace("TWOFACTORSECRET", "changed-secret")], previous), error => error.statusCode === 409);
});

test("Retry failed also repairs the previous semicolon parser's password-field fingerprint", async () => {
  const actualToken = `${Buffer.from("123456789012345678").toString("base64url")}.Ab12_-.${"z".repeat(36)}`;
  const line = `private@example.test;password-start:password-tail:${actualToken}:PRIVATE2FASECRET`;
  const savedPackage = { payload: { enabledFields: ["bio"], bios: ["Hello"] } };
  const options = { jobs: new Map(), enabledFields: value => value, loadAvatar: async () => null, snapshot: value => structuredClone(value), concurrency: workers };
  const old = createSalta7Humanizer({ ...options, extractToken: extractLegacySalta7AccountToken, client: {
    humanize: async token => {
      assert.equal(token, "password-tail");
      return { state: "failed", changed: [], taskPending: false, error: "Salta7 rejected this task. (HTTP 400) No valid tokens found." };
    }
  } });
  const previous = await old.run("order", [line], savedPackage, "old-format");
  const fixed = createSalta7Humanizer({ ...options, extractToken: extractSalta7AccountToken, legacyExtractTokens: value => [extractLegacySalta7AccountToken(value)], client: {
    humanize: async token => { assert.equal(token, actualToken); return { state: "success", changed: ["bio"], taskPending: false }; }
  } });
  const prepared = await fixed.prepareRetry(savedPackage, [line], previous);
  assert.equal((await fixed.run("order", [line], savedPackage, "new-format", null, null, prepared)).succeeded, 1);
  const accepted = structuredClone(previous); accepted.results[0].providerTaskId = "accepted-job";
  await assert.rejects(fixed.prepareRetry(savedPackage, [line], accepted), error => error.statusCode === 409);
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

test("single-account edits preserve other completed rows and never submit unselected rows after recovery", async () => {
  const calls = [];
  const savedPackage = { payload: { enabledFields: ["bio"], bios: ["New bio"] } };
  const fixture = humanizer({ humanize: async (token, _fields, control) => {
    calls.push(token); await control.onTaskCreated("selected-task");
    return { state: "pending", changed: [], taskPending: true, providerTaskId: "selected-task" };
  } });
  const prepared = await fixture.service.prepareTarget(savedPackage, ["one", "two", "three"], null, 1, "order");
  const pending = await fixture.service.run("order", ["one", "two", "three"], savedPackage, "job", null, null, prepared);
  assert.deepEqual(calls, ["two"]); assert.deepEqual(pending.targetIndices, [1]);
  const resumed = humanizer({ humanize: async (token, _fields, control) => {
    assert.equal(token, "two"); assert.equal(control.existingTaskId, "selected-task");
    return { state: "success", changed: ["bio"], taskPending: false };
  } });
  const done = await resumed.service.run("order", ["one", "two", "three"], { payload: {} }, "job", null, pending);
  assert.equal(done.status, "completed"); assert.equal(done.results[0].skipped, true); assert.equal(done.results[2].skipped, true);
  assert.equal(done.results[1].state, "success");
  const next = await resumed.service.prepareTarget(savedPackage, ["one", "two", "three"], done, 2, "order");
  assert.deepEqual(next.retainedResults[1], done.results[1]);
});

test("retry creates fresh tasks only for Failed rows, preserving successful/partial results, indices and package values", async () => {
  const tokens = ["one", "two", "three"], calls = [], progress = [];
  const savedPackage = { payload: { enabledFields: ["displayName"], displayNames: ["One", "Two", "Three"] } };
  let retry = false;
  const fixture = humanizer({ humanize: async (token, fields, options) => {
    calls.push({ token, fields, existingTaskId: options.existingTaskId });
    const providerTaskId = `${retry ? "retry" : "first"}-${token}`;
    await options.onTaskCreated(providerTaskId);
    return { state: retry || token === "one" ? "success" : token === "two" ? "failed" : "partial",
      changed: token === "two" && !retry ? [] : ["name"], error: token === "two" && !retry ? "Temporary error" : null, providerTaskId, taskPending: false };
  } });
  const previous = await fixture.service.run("order", tokens, savedPackage, "old-job");
  const saved = structuredClone(previous);
  retry = true; calls.length = 0;
  const prepared = await fixture.service.prepareRetry(savedPackage, tokens, previous);
  const result = await fixture.service.run("order", tokens, savedPackage, "retry-job", async job => progress.push(structuredClone(job)), null, prepared);
  assert.deepEqual(calls, [{ token: "two", fields: { name: "Two" }, existingTaskId: undefined }]);
  assert.deepEqual(result.results[0], previous.results[0]);
  assert.deepEqual(result.results[2], previous.results[2]);
  assert.equal(result.results[1].id, "order:2");
  assert.equal(result.results[1].providerTaskId, "retry-two");
  assert.equal(result.results[1].error, null);
  assert.equal(result.total, 3); assert.equal(result.completed, 3); assert.equal(result.succeeded, 2);
  assert.equal(result.results.filter(row => row.state === "failed").length, 0);
  assert.equal(progress[0].results[1].state, "pending");
  assert.deepEqual(progress[0].results[0], previous.results[0]);
  assert.deepEqual(previous, saved);
});

test("retry rejects pending, uncertain, incomplete, changed-account and no-failure snapshots before submitting", async () => {
  const fixture = humanizer({ humanize: async () => ({ state: "failed", changed: [], taskPending: false }) });
  const savedPackage = { payload: { enabledFields: ["bio"], bios: ["Hello"] } };
  const previous = await fixture.service.run("order", ["one"], savedPackage, "old");
  for (const patch of [{ status: "running" }, { results: [] }, { results: [{ ...previous.results[0], taskPending: true }] },
    { results: [{ ...previous.results[0], transportUncertain: true }] }, { results: [{ ...previous.results[0], state: "pending" }] },
    { results: [{ ...previous.results[0], state: "success" }] }, { results: [{ ...previous.results[0], state: "partial" }] }]) {
    await assert.rejects(fixture.service.prepareRetry(savedPackage, ["one"], { ...previous, ...patch }), { statusCode: 409 });
  }
  await assert.rejects(fixture.service.prepareRetry(savedPackage, ["replacement"], previous), { statusCode: 409 });
});

test("a pending retried task recovers by saved ID while retained successful rows are never submitted again", async () => {
  const savedPackage = { payload: { enabledFields: ["bio"], bios: ["Hello"] } };
  const initial = humanizer({ humanize: async token => ({ state: token === "one" ? "success" : "failed", changed: token === "one" ? ["bio"] : [], taskPending: false }) });
  const previous = await initial.service.run("order", ["one", "two"], savedPackage, "initial");
  const waiting = humanizer({ humanize: async (token, fields, options) => {
    assert.equal(token, "two"); await options.onTaskCreated("retry-accepted");
    return { state: "pending", changed: [], taskPending: true, providerTaskId: "retry-accepted" };
  } });
  const prepared = await waiting.service.prepareRetry(savedPackage, ["one", "two"], previous);
  const pending = await waiting.service.run("order", ["one", "two"], savedPackage, "retry", null, null, prepared);
  assert.equal(pending.status, "running");
  const resumed = humanizer({ humanize: async (token, fields, options) => {
    assert.equal(token, "two"); assert.equal(options.existingTaskId, "retry-accepted");
    return { state: "success", changed: ["bio"], taskPending: false };
  } });
  const done = await resumed.service.run("order", ["one", "two"], { payload: {} }, "retry", null, pending);
  assert.equal(done.succeeded, 2); assert.equal(done.status, "completed");
  assert.deepEqual(done.results[0], previous.results[0]);
});
