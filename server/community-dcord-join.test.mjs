import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createCommunityDcordJoinClient } from "./community-dcord-join.mjs";

const source = fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
const ast = ts.createSourceFile("index.mjs", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const code = name => ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(ast);
const token = "private-account-token", proxy = "http://proxy-user:proxy-password@proxy.example:8080";

function fixture({ wrongId = false, missingId = false, result = { success: true, status: "joined", boost: false } } = {}) {
  let time = 0;
  const calls = [];
  const scope = { Date: { now: () => time }, redactToken: () => "[hidden]", dcordTaskCreatePath: "/api/task/create", dcordTaskStatusPath: "/api/task/status",
    dcordTaskMaxWaitMs: 3, dcordTaskPollIntervalMs: 1,
    setTimeout: callback => { time++; callback(); },
    requestDcord: async (path, init) => {
      calls.push({ path, ...init });
      if (init.method === "POST") return missingId ? { status: "pending" } : { task_id: 12346, status: "pending" };
      return { task_id: wrongId ? 999 : 12346, type: "join", status: "completed", http_status: 200, result };
    }
  };
  const functions = ["removeBoostTokenTwoFactor", "extractDcordApiToken", "getDcordTaskId", "getDcordTaskStatus", "getDcordSuccessfulBoostCount",
    "isDcordBoostMembershipScreeningMessage", "normalizeDcordJoinResult", "normalizeDcordTaskResult", "createQueuedDcordResult", "runDcordBoostToken"];
  vm.runInNewContext(functions.map(code).join("\n") + ";this.run=runDcordBoostToken;", scope);
  return { calls, client: createCommunityDcordJoinClient({ run: scope.run, loadKey: async () => "private-api-key" }) };
}

test("production Dcord Join uses the documented async contract with boost false, invite code and assigned proxy", async () => {
  const f = fixture(); const saved = [];
  const result = await f.client.run(token, "invite-code", { proxy, onTaskCreated: async id => saved.push(id) });
  assert.deepEqual(JSON.parse(f.calls[0].body), { type: "join", token, invite: "invite-code", boost: false, proxy });
  assert.deepEqual(saved, ["12346"]); assert.equal(result.success, true); assert.equal(result.joinStatus, "joined");
  assert.equal(result.boostCount, 0); assert.equal(result.dcordTaskId, "12346");
  assert.equal(f.calls[1].path, "/api/task/status?task_id=12346");
});

test("a saved Dcord task is polled without another POST or an assigned proxy", async () => {
  const f = fixture();
  const result = await f.client.run(token, "invite-code", { existingTaskId: "12346" });
  assert.equal(result.success, true); assert.equal(f.calls.length, 1); assert.equal(f.calls[0].method, "GET");
  const fresh = fixture();
  assert.equal((await fresh.client.run(token, "invite-code", {})).success, false);
  assert.equal(fresh.calls.length, 0);
});

test("foreign task IDs and a missing accepted ID cannot become success or trigger another submission", async () => {
  for (const options of [{ wrongId: true }, { missingId: true }]) {
    const f = fixture(options);
    const result = await f.client.run(token, "invite-code", { proxy });
    assert.equal(result.success, false); assert.equal(result.transportUncertain, true);
    assert.equal(f.calls.filter(call => call.method === "POST").length, 1);
    assert.ok(f.calls.length <= 4);
  }
});

test("already-in-server results do not count as newly delivered accounts", async () => {
  const f = fixture({ result: { status: "already_in", boost: false } });
  const result = await f.client.run(token, "invite-code", { proxy });
  assert.equal(result.success, true); assert.equal(result.alreadyMember, true);
});

test("Dcord diagnostics redact credentials and distinguish provider authentication from invalid account tokens", async () => {
  for (const httpStatus of [401, 403, 429, 503]) {
    const client = createCommunityDcordJoinClient({ loadKey: async () => "private-api-key",
      run: async () => ({ status: "error", httpStatus, boostMessage: `Rejected ${token} ${proxy} proxy-password private-api-key` }) });
    const result = await client.run(token, "invite", { proxy });
    assert.equal(result.providerBlocked, true); assert.equal(result.providerStatus, undefined);
    for (const secret of [token, proxy, "proxy-password", "private-api-key"]) assert.ok(!result.boostMessage.includes(secret));
  }
  const invalid = createCommunityDcordJoinClient({ loadKey: async () => "key", run: async () => ({ status: "error", dcordTaskId: "saved-job", boostMessage: "Invalid token" }) });
  assert.equal((await invalid.run(token, "invite", { proxy })).providerStatus, "invalid");
});

test("Dcord routes use the saved account's proxy without reserving Boost Stock delivery proxies or opening Gateway", async () => {
  const load = vm.runInNewContext(`(${code("loadCommunityDcordJoinProxy")})`, {
    getDiscordOnlinerConfig: async () => ({ accounts: [{ discordUserId: "account", proxyUrl: proxy }] }),
    normalizeDiscordOnlinerProxyUrl: value => value, normalizeDcordProxyForDcord: value => value
  });
  assert.equal(await load({ discord_user_id: "account" }, token), proxy);
  await assert.rejects(load({ discord_user_id: "unassigned" }, token), /assigned Onliner proxy/);
});
