import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createPublicBoostHumanizer, customHumanizerPackage, publicHumanizerState, sanitizePublicBoostOrder } from "./public-boost-humanizer.mjs";
import { createSalta7Humanizer } from "./salta7-humanizer.mjs";
import { sanitizeHumanizerAvatar, validateHumanizerAvatar } from "./humanizer-avatar.mjs";
import { createHumanizerAvatarRateLimit } from "./humanizer-avatar-rate-limit.mjs";
import { getBoostProviderName } from "../shared/boost-providers.mjs";

const avatar = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const snapshotSource = ts.createSourceFile("index.mjs", fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const snapshotContext = {};
vm.runInNewContext(snapshotSource.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === "getHumanizerJobSnapshot").getText(snapshotSource) + ";this.snapshot = getHumanizerJobSnapshot;", snapshotContext);

const order = () => ({ uniqid: "example-order", provider: "dcord", service: "DCORD-BOOSTS", boostProvider: "salta7", status: "COMPLETED", amount: 4,
  serverName: "Example server", dcordResults: [{ token: "private-token", proxy: "private-proxy" }], details: "private Salta7 service error" });
const savedPackage = { id: "saved", name: "Community look", payload: { enabledFields: ["displayName", "bio", "avatar"], displayNames: ["Example"], bios: ["Hello"], avatars: [{ id: "private-asset" }] } };
const custom = { mode: "custom", tokenIndex: 1, custom: { displayName: "My community", bio: "Hello world", pronouns: "they/them", hypesquad: "balance" }, jobId: "" };

function fixture(options = {}) {
  let stored = { ...order(), ...options.order };
  const jobs = new Map(), runs = [], calls = [], packages = options.packages ?? [savedPackage];
  const pool = { query: async (sql, args) => {
    if (sql.startsWith("SELECT payload")) return { rows: options.missing ? [] : [{ payload: structuredClone(stored) }] };
    if (sql.includes("FROM humanizer_packages")) return { rows: args ? packages.filter(row => row.id === args[0]) : packages };
    if (sql.startsWith("UPDATE")) {
      if (["queued", "running"].includes(stored.humanizerStatus) || String(stored.humanizerJobId ?? "") !== args[2] || !["COMPLETED", "PARTIAL"].includes(stored.status)) return { rows: [] };
      stored = { ...stored, ...JSON.parse(args[1]) }; return { rows: [{ payload: structuredClone(stored) }] };
    }
    throw Error("Unexpected SQL");
  } };
  const service = createSalta7Humanizer({ jobs, enabledFields: value => value ?? [], extractToken: value => value,
    loadAvatar: async () => "data:image/png;base64,c2FtcGxl", snapshot: snapshotContext.snapshot,
    concurrency: async (items, _limit, action) => { for (let index = 0; index < items.length; index++) await action(items[index], index); },
    client: { humanize: async (token, fields, control) => {
      calls.push({ token, fields, existingTaskId: control.existingTaskId });
      await control.onTaskCreated(`private-provider-${token}`);
      return options.outcome?.(token) ?? { state: "success", changed: Object.keys(fields), taskPending: false };
    } }
  });
  const api = createPublicBoostHumanizer({ pool, service, jobs, avatarRateLimit: options.avatarRateLimit, loadTokens: async () => ["first", "second"],
    loadKey: async () => { if (options.keyFailure) throw Error("private Salta7 key error"); },
    enabledFields: value => value ?? [], verifyAssignments: async (order, tokens) => { if (options.verifyAssignments) return options.verifyAssignments(order, tokens); if (options.reassigned) throw Object.assign(Error("Accounts no longer available."), { statusCode: 409, expose: true }); },
    run: (...args) => {
      const run = service.run(args[0], args[1], args[2], args[3], async job => { stored.humanizerJob = structuredClone(job); }, args[4], args[5])
        .then(job => { stored.humanizerJob = job; stored.humanizerStatus = "completed"; return job; });
      runs.push(run); return run;
    }
  });
  async function request(action, body, ip = "192.0.2.1") {
    const res = { statusCode: 200, headers: {}, status(code) { this.statusCode = code; return this; }, set(key, value) { this.headers[key] = value; return this; }, json(data) { this.body = data; return this; } };
    await api[action]({ params: { uniqid: "example-order" }, body, ip }, res); return res;
  }
  return { request, read: () => stored, calls, finish: () => Promise.all(runs) };
}

test("BoostsPanel Monitor uses the same package, custom-all and assignment checks as Salta7", async () => {
  const panelOrder = { boostProvider: "boostspanel" };
  for (const input of [{ mode: "package", packageId: savedPackage.id }, { mode: "custom-all", custom: { bio: "Hello" } }]) {
    const api = fixture({ order: panelOrder });
    const catalog = await api.request("catalog");
    assert.equal(catalog.statusCode, 200);
    assert.equal(catalog.body.packages[0].id, savedPackage.id);
    const started = await api.request("start", input);
    assert.equal(started.statusCode, 202);
    assert.equal(started.body.deliveryProvider, "***");
    await api.finish();
    assert.deepEqual(api.calls.map(call => call.token), ["first", "second"]);
    assert.equal(publicHumanizerState(api.read()).canStartAll, false);
  }
  const reassigned = fixture({ order: panelOrder, reassigned: true });
  assert.equal((await reassigned.request("start", { mode: "package", packageId: savedPackage.id })).statusCode, 409);
  assert.equal(reassigned.calls.length, 0);
});

test("invalid uploads consume the IP budget before lookup; 429 includes retry timing and starts no job", async () => {
  let time = 0;
  const api = fixture({ missing: true, avatarRateLimit: createHumanizerAvatarRateLimit({ limit: 1, now: () => time }) });
  const input = { ...custom, custom: { avatar: "invalid" } };
  assert.equal((await api.request("start", input)).statusCode, 404);
  const blocked = await api.request("start", input);
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.headers["Retry-After"], "60");
  assert.equal(blocked.headers["Cache-Control"], "no-store");
  assert.match(blocked.body.message, /60 seconds/);
  assert.equal(api.calls.length, 0);
  assert.equal(api.read().humanizerJobId, undefined);
  assert.equal((await api.request("start", input, "192.0.2.2")).statusCode, 404);
  time = 60_000;
  assert.equal((await api.request("start", input)).statusCode, 404);
});

test("exhausted avatar budgets leave text updates and catalog reads available", async () => {
  const api = fixture({ avatarRateLimit: createHumanizerAvatarRateLimit({ limit: 1 }) });
  const input = { ...custom, custom: { avatar: "invalid" } };
  assert.equal((await api.request("start", input)).statusCode, 400);
  assert.equal((await api.request("start", input)).statusCode, 429);
  assert.equal((await api.request("catalog")).statusCode, 200);
  assert.equal((await api.request("start", custom)).statusCode, 202);
  await api.finish();
});

test("a custom upload is counted once and saved-avatar retries share that same IP budget", async () => {
  const api = fixture({ avatarRateLimit: createHumanizerAvatarRateLimit({ limit: 1 }),
    outcome: () => ({ state: "failed", changed: [], taskPending: false }) });
  assert.equal((await api.request("start", { ...custom, custom: { avatar } })).statusCode, 202);
  await api.finish();
  const retry = { retryFailed: true, jobId: api.read().humanizerJob.id };
  const blocked = await api.request("start", retry);
  assert.equal(blocked.statusCode, 429);
  assert.equal(api.calls.length, 1);
  assert.equal((await api.request("start", retry, "192.0.2.2")).statusCode, 202);
  await api.finish();
});

test("public boost snapshots whitelist customer data and aggregate results without credentials, provider details or job internals", () => {
  const source = { ...order(), humanizerStatus: "partial", humanizerJobId: "app-job", humanizerPackageSnapshot: savedPackage,
    humanizerJob: { id: "app-job", status: "completed", results: [
      { state: "success", token: "private-token", accountFingerprint: "private-hash", providerTaskId: "private-provider" },
      { state: "failed", error: "private Salta7 error" }, { state: "partial", skippedFields: ["Username"], error: "private error" }
    ] }, dcordRejoinJob: { results: [{ token: "private-token" }] }, unforeseenSecret: "private-secret" };
  const publicOrder = sanitizePublicBoostOrder(source);
  assert.ok(!JSON.stringify(publicOrder).includes("private"));
  assert.ok(!JSON.stringify(publicOrder).includes("salta7"));
  assert.equal(publicOrder.dcordResults[0].token, "***"); assert.equal(publicOrder.dcordResults[0].provider, "***"); assert.equal(publicOrder.boostProvider, undefined);
  assert.equal(publicOrder.humanizer.job.succeeded, 1); assert.equal(publicOrder.humanizer.job.partial, 1); assert.equal(publicOrder.humanizer.job.failed, 1);
  assert.equal(publicOrder.humanizer.job.canRetry, true);
  assert.equal(source.humanizerJob.results[1].error, "private Salta7 error");
});

test("custom profiles accept bounded fields and validated image uploads, rejecting URLs and transport overrides", () => {
  const row = customHumanizerPackage(custom.custom);
  assert.deepEqual(row.payload.enabledFields, ["displayName", "bio", "pronouns", "hypesquad"]);
  assert.equal(customHumanizerPackage({ avatar }).payload.avatars[0].dataUrl, avatar);
  assert.equal(validateHumanizerAvatar(avatar), avatar);
  assert.throws(() => validateHumanizerAvatar("data:image/png;base64," + Buffer.alloc(1024 * 1024 + 1).toString("base64")), { statusCode: 400 });
  assert.throws(() => validateHumanizerAvatar("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="), { statusCode: 400 });
  assert.throws(() => validateHumanizerAvatar(avatar.replace("image/png", "image/jpeg")), { statusCode: 400 });
  for (const input of [{}, { displayName: "x".repeat(33) }, { bio: "x".repeat(191) }, { pronouns: "x".repeat(41) }, { bio: 42 },
    { bio: "\u0000" }, { hypesquad: "invalid" }, { avatar: "https://example.com/image.png" }, { avatars: [{ id: "asset" }] },
    { avatarIds: ["asset"] }, { avatar: "data:image/png;base64,c2FtcGxl" }, { username: "name" }, { tokens: ["private-token"] }, { proxy: "private-proxy" }]) {
    assert.throws(() => customHumanizerPackage(input), { statusCode: 400 });
  }
});

test("one token's custom avatar is sent only to that account and scope survives failed-only retry", async () => {
  let retry = false;
  const api = fixture({ outcome: () => ({ state: retry ? "success" : "failed", changed: retry ? ["avatar"] : [], taskPending: false }) });
  const result = await api.request("start", { mode: "custom", tokenIndex: 1, custom: { avatar }, jobId: "" });
  assert.equal(result.statusCode, 202); await api.finish();
  assert.deepEqual(api.calls.map(call => call.token), ["second"]);
  assert.equal(api.calls[0].fields.avatar, await sanitizeHumanizerAvatar(avatar));
  assert.equal(api.read().humanizerPackageSnapshot.payload.avatars[0].dataUrl, await sanitizeHumanizerAvatar(avatar));
  const publicOrder = sanitizePublicBoostOrder(api.read());
  assert.equal(publicOrder.humanizer.job.tokenIndex, 1); assert.equal(publicOrder.humanizer.job.total, 1);
  assert.equal(publicOrder.humanizer.job.canRetry, true);
  assert.ok(!JSON.stringify(publicOrder).includes("base64"));
  const before = structuredClone(api.read().humanizerJob.results[0]);
  retry = true; api.calls.length = 0;
  assert.equal((await api.request("start", { retryFailed: true, jobId: api.read().humanizerJobId })).statusCode, 202);
  await api.finish(); assert.deepEqual(api.calls.map(call => call.token), ["second"]);
  assert.deepEqual(api.read().humanizerJob.results[0], before);
});

test("a truncated upload cannot claim a public job or reach the provider despite a valid PNG header", async () => {
  const truncated = "data:image/png;base64," + Buffer.from(avatar.split(",")[1], "base64").subarray(0, 24).toString("base64");
  validateHumanizerAvatar(truncated);
  for (const input of [{ mode: "custom", tokenIndex: 1 }, { mode: "custom-all" }]) {
    const api = fixture();
    assert.equal((await api.request("start", { ...input, custom: { avatar: truncated }, jobId: "" })).statusCode, 400);
    assert.equal(api.calls.length, 0); assert.equal(api.read().humanizerJobId, undefined);
  }
});

test("custom targeting is mandatory and packages can only be applied through Humanize all", async () => {
  for (const input of [{ ...custom, tokenIndex: undefined }, { ...custom, tokenIndex: -1 }, { ...custom, tokenIndex: 2 }, { ...custom, tokenIndex: 0.5 }, { ...custom, tokenIndex: "1" },
    { mode: "package", packageId: "saved", tokenIndex: 1 }]) {
    const api = fixture(); assert.equal((await api.request("start", input)).statusCode, 400); assert.equal(api.calls.length, 0);
  }
});

test("production snapshots retain custom scope so retry cannot resubmit a different account's earlier failure", async () => {
  const api = fixture({ outcome: () => ({ state: "failed", changed: [], taskPending: false }) });
  await api.request("start", { mode: "package", packageId: "saved", jobId: "" }); await api.finish();
  const originalFirst = structuredClone(api.read().humanizerJob.results[0]);
  await api.request("start", { ...custom, jobId: api.read().humanizerJobId }); await api.finish();
  assert.deepEqual(Array.from(api.read().humanizerJob.targetIndices), [1]);
  assert.equal(sanitizePublicBoostOrder(api.read()).humanizer.job.failed, 1);
  api.calls.length = 0;
  await api.request("start", { retryFailed: true, jobId: api.read().humanizerJobId }); await api.finish();
  assert.deepEqual(api.calls.map(call => call.token), ["second"]);
  assert.deepEqual(api.read().humanizerJob.results[0], originalFirst);
});

test("successful Humanize all cannot be repeated through any public mode, including with the current job ID", async () => {
  const api = fixture();
  assert.equal((await api.request("start", { mode: "package", packageId: "saved", jobId: "" })).statusCode, 202);
  await api.finish();
  const saved = structuredClone(api.read());
  const state = sanitizePublicBoostOrder(saved).humanizer;
  assert.equal(state.canStart, false); assert.equal(state.canStartAll, false); assert.equal(state.job.canRetry, false);
  for (const input of [custom, { mode: "package", packageId: "saved" }, { mode: "custom-all", custom: { bio: "Again" } }, { retryFailed: true }]) {
    const response = await api.request("start", { ...input, jobId: saved.humanizerJobId });
    assert.equal(response.statusCode, 409);
    assert.match(response.body.message, /already been humanized/);
  }
  assert.equal(api.calls.length, 2); assert.deepEqual(api.read(), saved);
});

test("successful custom accounts stay locked while untouched accounts remain eligible across scoped runs", async () => {
  const api = fixture();
  await api.request("start", custom); await api.finish();
  const first = structuredClone(api.read().humanizerJob.results[1]);
  let jobId = api.read().humanizerJobId;
  assert.equal(publicHumanizerState(api.read()).canStart, true);
  assert.equal(publicHumanizerState(api.read()).canStartAll, false);
  for (const input of [custom, { mode: "package", packageId: "saved" }, { mode: "custom-all", custom: { bio: "Again" } }]) {
    assert.equal((await api.request("start", { ...input, jobId })).statusCode, 409);
  }
  assert.equal((await api.request("start", { ...custom, tokenIndex: 0, jobId })).statusCode, 202);
  await api.finish();
  assert.deepEqual(api.calls.map(call => call.token), ["second", "first"]);
  assert.deepEqual(api.read().humanizerJob.results[1], first);
  assert.equal(publicHumanizerState(api.read()).canStart, false);
  jobId = api.read().humanizerJobId;
  for (const tokenIndex of [0, 1]) assert.equal((await api.request("start", { ...custom, tokenIndex, jobId })).statusCode, 409);
});

test("mixed results lock successes while failed-only retry remains available", async () => {
  {
    let retry = false;
    const api = fixture({ outcome: token => ({ state: token === "first" || retry ? "success" : "failed", changed: ["bio"], taskPending: false }) });
    await api.request("start", { mode: "package", packageId: "saved", jobId: "" }); await api.finish();
    const state = publicHumanizerState(api.read()), jobId = api.read().humanizerJobId;
    assert.equal(state.canStart, true); assert.equal(state.canStartAll, false); assert.equal(state.job.canRetry, true);
    assert.equal((await api.request("start", { ...custom, tokenIndex: 0, jobId })).statusCode, 409);
    assert.equal((await api.request("start", { mode: "package", packageId: "saved", jobId })).statusCode, 409);
    retry = true; api.calls.length = 0;
    assert.equal((await api.request("start", { retryFailed: true, jobId })).statusCode, 202);
    await api.finish();
    assert.deepEqual(api.calls.map(call => call.token), ["second"]);
    assert.equal(publicHumanizerState(api.read()).canStart, false);
  }
});

test("Partial accounts can be customized again while successful accounts remain locked", async () => {
  let repeated = false;
  const api = fixture({ outcome: token => ({ state: token === "first" || repeated ? "success" : "partial", changed: ["bio"], taskPending: false }) });
  await api.request("start", { mode: "package", packageId: "saved", jobId: "" }); await api.finish();
  const savedSuccess = structuredClone(api.read().humanizerJob.results[0]);
  const state = publicHumanizerState(api.read()), jobId = api.read().humanizerJobId;
  assert.equal(state.canStart, true); assert.equal(state.canStartAll, false);
  assert.equal((await api.request("start", { ...custom, tokenIndex: 0, jobId })).statusCode, 409);
  repeated = true; api.calls.length = 0;
  assert.equal((await api.request("start", { ...custom, tokenIndex: 1, jobId })).statusCode, 202);
  await api.finish();
  assert.deepEqual(api.calls.map(call => call.token), ["second"]);
  assert.deepEqual(api.read().humanizerJob.results[0], savedSuccess);
  assert.equal(publicHumanizerState(api.read()).canStart, false);
  assert.equal((await api.request("start", { ...custom, jobId: api.read().humanizerJobId })).statusCode, 409);
});

test("all-Partial results keep Humanize all and Custom all available", async () => {
  for (const input of [{ mode: "package", packageId: "saved" }, { mode: "custom-all", custom: { bio: "Try again" } }]) {
    const api = fixture({ outcome: () => ({ state: "partial", changed: ["bio"], taskPending: false }) });
    await api.request("start", { mode: "package", packageId: "saved", jobId: "" }); await api.finish();
    const state = publicHumanizerState(api.read());
    assert.equal(state.canStart, true); assert.equal(state.canStartAll, true); assert.equal(state.job.canRetry, false);
    assert.equal((await api.request("start", { ...input, jobId: api.read().humanizerJobId })).statusCode, 202);
    await api.finish();
    assert.equal(api.calls.length, 4);
  }
});

test("legacy completed orders without job details cannot claim another public Humanizer run", async () => {
  const api = fixture({ order: { humanizerStatus: "completed" } });
  assert.equal(publicHumanizerState(api.read()).canStart, false);
  assert.equal((await api.request("start", custom)).statusCode, 409);
  assert.equal(api.calls.length, 0);
});

test("single-account customization checks ownership of the selected account only", async () => {
  const checked = [];
  const api = fixture({ verifyAssignments: async (_order, tokens) => { checked.push([...tokens]); assert.deepEqual(tokens, ["second"]); } });
  assert.equal((await api.request("start", custom)).statusCode, 202); await api.finish();
  assert.deepEqual(checked, [["second"]]);
  assert.deepEqual(api.calls.map(call => call.token), ["second"]);
});

test("order-scoped package catalog returns names and supported fields, never payloads or avatar assets", async () => {
  const api = fixture({ packages: [savedPackage, { id: "unsupported", payload: { enabledFields: ["username"] } }] });
  const result = await api.request("catalog");
  assert.deepEqual(result.body.packages, [{ id: "saved", name: "Community look", fields: ["displayName", "bio", "avatar"], counts: { displayName: 1, bio: 1, avatar: 1 } }]);
  assert.ok(!JSON.stringify(result.body).includes("private"));
  assert.equal((await fixture({ missing: true }).request("catalog")).statusCode, 404);
});

test("package counts describe supported entries without exposing names, bios or image assets", async () => {
  const api = fixture({ packages: [{ id: "variety", name: "Variety", payload: { enabledFields: ["displayName", "bio", "pronouns", "avatar", "hypesquad", "username"],
    displayNames: ["private-name-one", "private-name-two"], bios: ["private-bio"], pronouns: ["private-pronoun"],
    avatars: [{ id: "private-one" }, { id: "private-two" }, { id: "private-three" }], hypesquad: "random", usernames: ["private-username"] } }] });
  const result = await api.request("catalog");
  assert.deepEqual(result.body.packages[0].counts, { displayName: 2, bio: 1, pronouns: 1, avatar: 3, hypesquad: 1 });
  assert.ok(!JSON.stringify(result.body).includes("private"));
  assert.ok(!JSON.stringify(result.body).includes("username"));
});

test("Custom all applies validated fields to every owned account and retries only failed accounts", async () => {
  let retry = false;
  const checked = [];
  const api = fixture({ verifyAssignments: async (_order, tokens) => checked.push([...tokens]),
    outcome: token => ({ state: token === "second" && !retry ? "failed" : "success", changed: ["name", "avatar"], taskPending: false }) });
  const input = { mode: "custom-all", custom: { displayName: "Everyone", avatar }, jobId: "" };
  assert.equal((await api.request("start", input)).statusCode, 202); await api.finish();
  assert.deepEqual(checked[0], ["first", "second"]);
  assert.deepEqual(api.calls.map(call => call.token), ["first", "second"]);
  const cleanAvatar = await sanitizeHumanizerAvatar(avatar);
  for (const call of api.calls) { assert.equal(call.fields.name, "Everyone"); assert.equal(call.fields.avatar, cleanAvatar); }
  assert.equal(api.read().humanizerPackageSnapshot.name, "Custom all");
  const original = structuredClone(api.read().humanizerJob.results[0]);
  const publicOrder = sanitizePublicBoostOrder(api.read());
  assert.equal(publicOrder.humanizer.job.tokenIndex, null); assert.equal(publicOrder.humanizer.job.total, 2);
  assert.ok(!JSON.stringify(publicOrder).includes("base64"));
  assert.equal((await api.request("start", input)).statusCode, 409);
  retry = true; api.calls.length = 0;
  assert.equal((await api.request("start", { retryFailed: true, jobId: api.read().humanizerJobId })).statusCode, 202); await api.finish();
  assert.deepEqual(checked[1], ["second"]);
  assert.deepEqual(api.calls.map(call => call.token), ["second"]);
  assert.deepEqual(api.read().humanizerJob.results[0], original);
});

test("Custom all rejects mixed scopes, unsafe uploads and lost ownership before submission", async () => {
  for (const input of [{ mode: "custom-all", custom: { displayName: "Name" }, tokenIndex: 0 },
    { mode: "custom-all", custom: { displayName: "Name" }, packageId: "saved" }, { mode: "custom-all", custom: {} },
    { mode: "custom-all", custom: { avatar: "https://example.com/image.png" } }]) {
    const api = fixture(); assert.equal((await api.request("start", input)).statusCode, 400); assert.equal(api.calls.length, 0);
  }
  const api = fixture({ reassigned: true });
  assert.equal((await api.request("start", { mode: "custom-all", custom: { displayName: "Name" } })).statusCode, 409);
  assert.equal(api.calls.length, 0);
});

test("public package and custom runs use server-owned accounts, preserve a retry snapshot and return safe progress", async () => {
  for (const input of [{ mode: "package", packageId: "saved", jobId: "" }, custom]) {
    const api = fixture(); const result = await api.request("start", input);
    assert.equal(result.statusCode, 202, result.body?.message); await api.finish();
    assert.equal(api.calls.length, input.mode === "custom" ? 1 : 2); assert.deepEqual(api.calls.map(call => call.token), input.mode === "custom" ? ["second"] : ["first", "second"]);
    assert.ok(!JSON.stringify(result.body).includes("private"));
    assert.equal(api.read().humanizerPackageSnapshot.name, input.mode === "custom" ? "Custom profile" : "Community look");
    assert.equal(api.read().humanizerJob.succeeded, input.mode === "custom" ? 1 : 2);
    if (input.mode === "custom") { assert.equal(api.calls[0].fields.name, "My community"); assert.equal(api.calls[0].fields.avatar, undefined); }
    else assert.equal(api.calls[0].fields.avatar, "data:image/png;base64,c2FtcGxl");
  }
});

test("concurrent or replayed public submissions start one job and stale requests cannot overwrite it", async () => {
  const api = fixture(); const results = await Promise.all([api.request("start", custom), api.request("start", custom)]);
  assert.deepEqual(results.map(result => result.statusCode).sort(), [202, 409]); await api.finish();
  assert.equal((await api.request("start", custom)).statusCode, 409); assert.equal(api.calls.length, 1);
});

test("public retry uses the last custom snapshot and only resubmits failed profiles", async () => {
  let retry = false;
  const api = fixture({ outcome: token => ({ state: !retry && token === "second" ? "failed" : "success", changed: ["bio"], taskPending: false }) });
  await api.request("start", custom); await api.finish();
  const jobId = api.read().humanizerJobId; retry = true; api.calls.length = 0;
  const result = await api.request("start", { retryFailed: true, jobId }); await api.finish();
  assert.equal(result.statusCode, 202, result.body?.message);
  assert.deepEqual(api.calls.map(call => call.token), ["second"]); assert.equal(api.read().humanizerJob.succeeded, 1);
});

test("public runs reject unsafe or ineligible requests before any external task, and hide service failures", async () => {
  for (const patch of [{ status: "PROCESS" }, { status: "CANCELLED" }, { status: "HUMANIZING" }, { boostProvider: "dcord" },
    { expiredAt: "2000-01-01T00:00:00Z" }, { humanizerStatus: "running" }, { humanizerError: "private uncertain error" },
    { humanizerJob: { results: [{ state: "failed", transportUncertain: true }] } }, { humanizerJob: { results: [{ state: "pending", taskPending: true }] } }]) {
    const api = fixture({ order: patch }); assert.equal((await api.request("start", custom)).statusCode, 409); assert.equal(api.calls.length, 0);
  }
  for (const input of [{ ...custom, tokens: ["private-token"] }, { mode: "custom", custom: { avatar: "https://example.com" } }, { mode: "package", packageId: "absent" }, { ...custom, packageId: "saved" }]) {
    const api = fixture(); assert.ok([400, 404].includes((await api.request("start", input)).statusCode)); assert.equal(api.calls.length, 0);
  }
  assert.equal((await fixture({ reassigned: true }).request("start", custom)).statusCode, 409);
  const keyFailure = await fixture({ keyFailure: true }).request("start", custom);
  assert.equal(keyFailure.statusCode, 503); assert.ok(!JSON.stringify(keyFailure.body).includes("private"));
  assert.equal(publicHumanizerState({ ...order(), humanizerStatus: "failed", humanizerError: "private" }).canStart, false);
});

test("the public status route always sanitizes boost orders, including active admin sessions", async () => {
  const source = fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
  const ast = ts.createSourceFile("index.mjs", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const route = ast.statements.find(node => ts.isExpressionStatement(node) && ts.isCallExpression(node.expression)
    && node.expression.expression.getText(ast) === "app.get" && node.expression.arguments[0]?.text === "/api/public/orders/:uniqid/status").getText(ast);
  for (const signedIn of [false, true]) {
    let handler;
    const scope = { app: { get: (_path, action) => { handler = action; } }, pool: { query: async () => ({ rows: [{ payload: order() }] }) },
      summarizeBoostTokenStock: () => ({ oneMonth: 1, threeMonth: 1 }), loadBoostTokenStock: async () => ({}),
      recoverStaleDcordBoostOrder: async value => value, hasActiveSession: async () => signedIn, sanitizePublicBoostOrder };
    vm.runInNewContext(route, scope);
    const res = { set() { return this; }, json(body) { this.body = body; return this; } };
    await handler({ params: { uniqid: "example-order" } }, res, error => { throw error; });
    assert.equal(res.body.boostProvider, undefined); assert.equal(res.body.dcordResults[0].token, "***");
    assert.ok(!JSON.stringify(res.body).includes("private")); assert.equal(res.body.humanizer.available, true);
  }
});

test("production assignment guard rejects accounts transferred to another order or expired in Rotating stock", async () => {
  const source = fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
  const ast = ts.createSourceFile("index.mjs", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const wiring = ast.statements.find(node => ts.isVariableStatement(node)
    && node.declarationList.declarations.some(declaration => declaration.name.getText(ast) === "publicBoostHumanizer")).getText(ast);
  for (const rotating of [false, true]) {
    const current = { ...order(), boostStockPool: rotating ? "rotating" : "regular" };
    let rows = [{ token: "account", orderId: current.uniqid, status: "in_use", customerEndsAt: "2099-01-01T00:00:00Z" }];
    const scope = { createPublicBoostHumanizer: options => options, pool: {}, salta7Humanizer: {}, loadDcordOrderTokens() {}, loadSalta7ApiKey() {}, runSalta7BoostHumanizer() {}, normalizeHumanizerEnabledFields() {}, humanizerJobs: new Map(),
      loadUsedBoostTokenHistory: async () => rows, rotatingBoostStock: { list: async () => rows } };
    vm.runInNewContext(wiring + ";this.guard = publicBoostHumanizer.verifyAssignments;", scope);
    await scope.guard(current, ["account"]);
    rows = [{ ...rows[0], orderId: "another-order" }];
    await assert.rejects(scope.guard(current, ["account"]), error => error.statusCode === 409);
    rows = [];
    await assert.rejects(scope.guard(current, ["account"]), error => error.statusCode === 409);
    if (rotating) {
      rows = [{ token: "account", orderId: current.uniqid, status: "in_use", customerEndsAt: "2000-01-01T00:00:00Z" }];
      await assert.rejects(scope.guard(current, ["account"]), error => error.statusCode === 409);
    }
  }
});

test("public pause/resume responses stay customer-safe while admin controls retain their account details", async () => {
  const source = fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
  const ast = ts.createSourceFile("index.mjs", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  for (const [name, initialStatus] of [["pauseDcordBoostOrder", "PROCESS"], ["pauseDcordBoostOrder", "PAUSED"], ["resumeDcordBoostOrderHandler", "PAUSED"]]) {
    const code = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(ast);
    for (const publicRequest of [false, true]) {
      const stored = { ...order(), status: initialStatus };
      let revealed = 0;
      const scope = { pool: { query: async () => ({ rows: [{ payload: stored }] }) }, sanitizePublicBoostOrder, getBoostProviderName,
        revealDcordOrderTokens: async value => { revealed++; return value; }, saveTrackedOrderPayload: async () => {},
        dcordOrderPausedJobs: new Set(), dcordOrderRetryTimers: new Map(), dcordOrderProcessingJobs: new Set([stored.uniqid]),
        isRunnableDcordResult: () => true, loadDcordOrderTokens: async () => ["private-token"], extractDiscordInviteCode: () => "invite",
        dcordCircuitOpenUntil: 0 };
      vm.runInNewContext(code + `;this.handler = ${name};`, scope);
      const res = { set() { return this; }, json(body) { this.body = body; return this; } };
      await scope.handler({ path: publicRequest ? "/api/public/orders/example/boost-pause" : "/api/dcord/boost-orders/example/pause", params: { uniqid: stored.uniqid } }, res, error => { throw error; });
      assert.equal(revealed, publicRequest ? 0 : 1);
      if (publicRequest) { assert.equal(res.body.dcordResults[0].token, "***"); assert.ok(!JSON.stringify(res.body).includes("private")); assert.equal(res.body.boostProvider, undefined); }
    }
  }
});
