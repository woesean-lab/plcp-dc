import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { EventEmitter } from "node:events";
import ts from "typescript";
import { createRocketJoiner, createRocketService, normalizeRocketInput, registerRocketRoutes } from "./rocket.mjs";
import { discordFailureDetails } from "./discord-join-diagnostics.mjs";

const source = fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
const ast = ts.createSourceFile("index.mjs", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const fn = name => ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(ast);
const scope = {};
vm.runInNewContext(fn("answerCommunityApplicationField") + ";this.answer = answerCommunityApplicationField", scope);
const ok = payload => ({ response: { status: 200, ok: true }, payload });
const missing = { response: { status: 404, ok: false }, payload: { code: 10007 } };
const account = { token: "private-token", proxyUrl: "http://secret:password@proxy:80" };
const destination = { guildId: "123456789012345678", invite: "sample-server" };
const id = "11111111-1111-4111-8111-111111111111";
const input = { invite: "sample-server", amount: 1, duration: 1 };

function joiner(responses, { gatewayUser = { id: "user" }, sessionId = "ready-session" } = {}) {
  const calls = [];
  const join = createRocketJoiner({ send: async (...args) => {
    calls.push(args);
    assert.ok(responses.length, `Unexpected request: ${args[0]}`);
    const result = responses.shift();
    if (result instanceof Error) throw result;
    return result;
  }, withGatewaySession: async (selected, task) => {
    assert.equal(selected.token, account.token);
    assert.equal(selected.proxyUrl, account.proxyUrl);
    assert.equal(calls.length, 0, "REST must wait for Gateway READY");
    return task(gatewayUser, { sessionId });
  }, answerField: scope.answer, failureDetails: discordFailureDetails });
  return { calls, run: () => join(account, destination) };
}

test("Rocket joins open servers through Humanizer transport and verifies membership", async () => {
  const api = joiner([ok({ id: "user" }), missing, ok({ guild: { id: destination.guildId } }), ok({ pending: false })]);
  assert.equal((await api.run()).state, "joined");
  assert.deepEqual(api.calls.find(call => call[3] === "POST"), ["invites/sample-server", account.proxyUrl, account.token, "POST", { session_id: "ready-session" }]);
  assert.ok(api.calls.every(call => call[1] === account.proxyUrl && call[2] === account.token));
  assert.equal(api.calls.some(call => /premium|boost|oauth|requests/.test(call[0])), false);
});

test("Rocket waits for the existing Onliner IDENTIFY workflow and uses its real READY session in the join body", async () => {
  const sockets = [];
  class Socket extends EventEmitter {
    static OPEN = 1;
    readyState = 1;
    sent = [];
    closed = false;
    constructor(_url, options) { super(); this.options = options; sockets.push(this); }
    send(value) { this.sent.push(JSON.parse(value)); }
    close() { this.closed = true; this.emit("close", 1000); }
  }
  const gatewayScope = {
    WebSocket: Socket, discordOnlinerRuntimes: new Map(),
    createDiscordOnlinerProxyAgent: value => value,
    setTimeout: () => ({}), clearTimeout() {},
    setInterval: () => ({ unref() {} }), clearInterval() {}
  };
  vm.runInNewContext(["createDiscordGatewayIdentityProperties", "createDiscordGatewayClientState", "runWithHumanizerGatewaySession"].map(fn).join("\n") + ";this.withGateway = runWithHumanizerGatewaySession;", gatewayScope);
  const calls = [];
  const responses = [ok({ id: "user" }), missing, ok({ guild: { id: destination.guildId } }), ok({ pending: false })];
  const join = createRocketJoiner({
    withGatewaySession: gatewayScope.withGateway,
    send: async (...args) => { assert.equal(sockets[0].closed, false); calls.push(args); return responses.shift(); },
    answerField: scope.answer, failureDetails: discordFailureDetails
  });
  const result = join(account, destination);
  assert.equal(calls.length, 0);
  assert.equal(sockets[0].options.agent, account.proxyUrl);
  sockets[0].emit("message", JSON.stringify({ op: 10, d: { heartbeat_interval: 45000 } }));
  const identify = sockets[0].sent[0];
  assert.equal(identify.op, 2);
  assert.equal(identify.d.token, account.token);
  assert.equal(identify.d.properties.os, "Windows");
  assert.equal(identify.d.properties.browser, "Discord Client");
  assert.equal(identify.d.properties.device, "desktop");
  assert.equal(identify.d.capabilities, 16381);
  assert.equal(identify.d.compress, false);
  assert.deepEqual(identify.d.client_state, JSON.parse(JSON.stringify(gatewayScope.createDiscordGatewayClientState())));
  assert.equal(identify.d.intents, undefined);
  assert.equal(calls.length, 0, "IDENTIFY alone must not start REST requests");
  sockets[0].emit("message", JSON.stringify({ op: 0, t: "READY", d: { user: { id: "user" }, session_id: "actual-gateway-session" } }));
  assert.equal((await result).state, "joined");
  assert.deepEqual(calls.find(call => call[3] === "POST")[4], { session_id: "actual-gateway-session" });
  assert.equal(sockets[0].closed, true, "Close the temporary connection after the join workflow settles");
});

test("missing Gateway sessions and mismatched REST/Gateway identities cannot submit a join", async () => {
  const missingSession = joiner([], { sessionId: "" });
  await assert.rejects(missingSession.run, /did not return a session ID/);
  assert.equal(missingSession.calls.length, 0);
  const mismatched = joiner([ok({ id: "another-user" })]);
  await assert.rejects(mismatched.run, /does not match its Gateway account/);
  assert.equal(mismatched.calls.length, 1);
});

test("a Gateway disconnect between account checks prevents the subsequent join write", async () => {
  let active = true;
  const calls = [];
  const join = createRocketJoiner({
    withGatewaySession: async (_account, task) => task({ id: "user" }, { sessionId: "session", isActive: () => active }),
    send: async (...args) => {
      calls.push(args);
      if (args[0] === "users/@me") return ok({ id: "user" });
      active = false;
      return missing;
    }, answerField: scope.answer, failureDetails: discordFailureDetails
  });
  await assert.rejects(join(account, destination), /Gateway disconnected/);
  assert.equal(calls.length, 2);
  assert.equal(calls.some(call => call[3] === "POST"), false);
});

test("Rocket sends Experimental Join form answers without approving the application", async () => {
  const fields = [{ field_type: "TERMS", label: "Rules" }, { field_type: "TEXT_INPUT" }, { field_type: "PARAGRAPH" }, { field_type: "MULTIPLE_CHOICE", values: ["First"] }];
  const api = joiner([ok({ id: "user" }), missing, ok({ guild: { id: destination.guildId } }), missing, ok({ version: "v1", form_fields: fields }), ok({ status: "SUBMITTED" }), missing]);
  assert.equal((await api.run()).state, "application_submitted");
  const put = api.calls.find(call => call[3] === "PUT");
  assert.equal(put[0], `guilds/${destination.guildId}/requests/@me`);
  assert.equal(put[4].version, "v1");
  assert.deepEqual(put[4].form_fields.map(field => field.response), [true, "I would like to join this server.", "I would like to join this server.", 0]);
  assert.equal(api.calls.some(call => /ack|approve|oauth/.test(call[0])), false);
});

test("already joined accounts are skipped; pending members submit without another invite POST", async () => {
  const existing = joiner([ok({ id: "user" }), ok({ pending: false })]);
  assert.equal((await existing.run()).state, "already_member");
  assert.equal(existing.calls.length, 2);
  const pending = joiner([ok({ id: "user" }), ok({ pending: true }), ok({ version: "v1", form_fields: [{ field_type: "TERMS" }] }), ok({}), ok({ pending: false })]);
  assert.equal((await pending.run()).state, "joined");
  assert.equal(pending.calls.some(call => call[3] === "POST"), false);
});

test("CAPTCHA and invalid tokens stop without a second submission or application", async () => {
  for (const denied of [
    { response: { status: 400, ok: false }, payload: { captcha_key: ["required"], captcha_sitekey: "site" } },
    { response: { status: 401, ok: false }, payload: { message: account.token } }
  ]) {
    const api = joiner([ok({ id: "user" }), missing, denied]);
    await assert.rejects(api.run, error => { assert.equal(error.uncertain, false); assert.ok(!error.message.includes(account.token)); return true; });
    assert.equal(api.calls.length, 3);
  }
});

test("account-check HTTP 401 reports authentication failure and never attempts a join", async () => {
  const api = joiner([{ response: { status: 401, ok: false }, payload: { message: "401: Unauthorized" } }]);
  await assert.rejects(api.run, error => {
    assert.equal(error.uncertain, false);
    assert.match(error.message, /HTTP 401.*authentication.*stock line format/);
    return true;
  });
  assert.equal(api.calls.length, 1);
  assert.equal(api.calls[0][0], "users/@me");
});

test("invite failures retain original Discord code and field evidence without guessing from HTTP 400", async () => {
  const api = joiner([ok({ id: "user" }), missing, {
    response: { status: 400, ok: false }, payload: { code: 50035, message: "Invalid Form Body", errors: {
      session_id: { _errors: [{ code: "BASE_TYPE_REQUIRED", message: "ignored field value" }] }
    } }
  }]);
  await assert.rejects(api.run, error => {
    assert.equal(error.rocketDiagnostics.stage, "Rocket invite acceptance");
    assert.equal(error.rocketDiagnostics.discordCode, 50035);
    assert.equal(error.rocketDiagnostics.verificationRequired, false);
    assert.deepEqual(error.rocketDiagnostics.errorFields, ["session_id: BASE_TYPE_REQUIRED"]);
    assert.match(error.message, /Invalid Form Body/);
    assert.doesNotMatch(error.message, /CAPTCHA/);
    return true;
  });
  assert.equal(api.calls.length, 3);
});

test("verification field presence is explicit and durable but raw challenge data is never saved or resubmitted", async () => {
  const api = joiner([ok({ id: "user" }), missing, {
    response: { status: 400, ok: false }, payload: { captcha_key: ["Update your app"], captcha_sitekey: "secret-sitekey",
      captcha_rqdata: "secret-rqdata", captcha_rqtoken: "secret-rqtoken", captcha_service: "hcaptcha" }
  }]);
  const saved = service(api.run);
  await saved.api.start(input, id);
  const run = await settle(saved.api);
  assert.equal(run.results[0].diagnostics.verificationRequired, true);
  assert.deepEqual(run.results[0].diagnostics.verificationFields, ["captcha_sitekey", "captcha_key", "captcha_service"]);
  assert.match(run.results[0].message, /Response fields: captcha_sitekey, captcha_key, captcha_service/);
  for (const secret of ["secret-sitekey", "secret-rqdata", "secret-rqtoken", account.token, account.proxyUrl]) {
    assert.equal(JSON.stringify([...saved.store]).includes(secret), false);
  }
  assert.equal(api.calls.length, 3);
  await saved.api.start(input, id);
  assert.equal(api.calls.length, 3, "Reading or retrying the same receipt never submits again");
});

test("the production Humanizer transport flags non-JSON HTTP errors without copying their raw body into diagnostics", async () => {
  const scope = {
    discordApiBase: "https://discord.com/api/v10", normalizeDiscordOnlinerProxyUrl: value => value,
    runHumanizerPrimpHelper: async () => ({ status: 400, body: "<html>private-proxy-error</html>", headers: {} }),
    recordDiscordOnlinerProxyHealth() {}
  };
  vm.runInNewContext(fn("requestHumanizerDiscordWithPrimp") + ";this.send = requestHumanizerDiscordWithPrimp;", scope);
  const result = await scope.send("invites/sample", account.proxyUrl);
  assert.equal(result.nonJsonResponse, true);
  const api = joiner([ok({ id: "user" }), missing, result]);
  await assert.rejects(api.run, error => {
    assert.equal(error.rocketDiagnostics.nonJsonResponse, true);
    assert.equal(error.rocketDiagnostics.verificationRequired, false);
    assert.doesNotMatch(JSON.stringify(error.rocketDiagnostics), /private-proxy-error/);
    return true;
  });
});

test("unconfirmed membership and unsupported forms never become joined", async () => {
  for (const form_fields of [[], [{ field_type: "UNKNOWN" }]]) {
    const api = joiner([ok({ id: "user" }), missing, ok({}), missing, ok({ form_fields })]);
    await assert.rejects(api.run, error => error.uncertain === true);
    assert.equal(api.calls.some(call => call[3] === "PUT"), false);
  }
});

function service(join = async () => ({ state: "joined", message: "Joined." })) {
  const store = new Map(); let prepared = 0; let joined = 0; let clock = Date.now();
  const api = createRocketService({ load: async key => store.get(key), save: async (key, value) => { store.set(key, value); },
    claim: async (key, value) => { if (store.has(key)) return false; store.set(key, value); return true; },
    prepare: async () => { prepared++; return { guildId: destination.guildId, accounts: [account] }; },
    join: async (...args) => { joined++; return join(...args); }, now: () => clock });
  return { api, store, advance: () => { clock += 360000; }, counts: () => ({ prepared, joined }) };
}
async function settle(api) { for (let i = 0; i < 20; i++) { const run = await api.read(id); if (run.status !== "running") return run; await new Promise(resolve => setImmediate(resolve)); } assert.fail("Run did not settle"); }

test("persistent request claims deduplicate concurrent submissions and reloaded results", async () => {
  const testService = service();
  await Promise.all([testService.api.start(input, id), testService.api.start(input, id)]);
  assert.equal((await settle(testService.api)).results[0].state, "joined");
  await testService.api.start(input, id);
  assert.deepEqual(testService.counts(), { prepared: 1, joined: 1 });
  await assert.rejects(testService.api.start({ ...input, duration: 3 }, id), error => error.statusCode === 409);
  assert.ok(!JSON.stringify([...testService.store]).includes(account.token));
});

test("transport uncertainty is persisted with secrets redacted and no retries", async () => {
  const testService = service(async () => { throw new Error(`Connection failed ${account.token} ${account.proxyUrl}`); });
  await testService.api.start(input, id);
  const run = await settle(testService.api);
  assert.equal(run.status, "uncertain"); assert.equal(run.results[0].state, "uncertain");
  assert.ok(!JSON.stringify(run).includes(account.token)); assert.ok(!JSON.stringify(run).includes("password"));
  assert.equal(testService.counts().joined, 1);
});

test("a run in which every account is rejected is failed rather than completed", async () => {
  const rejected = service(async () => { throw Object.assign(new Error("Account authentication failed (HTTP 401)."), { uncertain: false }); });
  await rejected.api.start(input, id);
  const run = await settle(rejected.api);
  assert.equal(run.status, "failed");
  assert.equal(run.results[0].state, "failed");
  assert.match(run.message, /every selected account/);
  assert.equal(rejected.counts().joined, 1);
});

test("the production Rocket stock adapter passes only the token for bare, three-field and four-field lines", async () => {
  const node = ast.statements.find(node => ts.isVariableStatement(node) && node.declarationList.declarations.some(declaration => declaration.name.getText(ast) === "rocketService"));
  const lines = ["account-token", "person@example.test:password:account-token", "person@example.test:password:account-token:two-factor-secret"];
  for (const line of lines) {
    let adapter;
    const stock = { oneMonth: [line], threeMonth: ["other-token"] };
    const adapterScope = {
      createRocketService: value => { adapter = value; }, loadEncryptedSetting() {}, saveEncryptedSetting() {},
      createRocketJoiner: () => {}, sendHumanizerDiscordRequest() {}, answerCommunityApplicationField() {}, discordFailureDetails,
      runWithHumanizerGatewaySession() {},
      loadBoostTokenStock: async () => stock,
      resolveDiscordInvite: async () => ({ guildId: destination.guildId }),
      reserveDcordProxies: async () => [account.proxyUrl], normalizeDiscordOnlinerProxyUrl: value => value
    };
    vm.runInNewContext(fn("extractDcordApiToken") + "\n" + fn("removeBoostTokenTwoFactor") + "\n" + node.getText(ast), adapterScope);
    const prepared = await adapter.prepare(input);
    assert.equal(prepared.accounts[0].token, "account-token");
    assert.equal(prepared.accounts[0].proxyUrl, account.proxyUrl);
    assert.equal(stock.oneMonth[0], line);
  }
});

test("stale runs after interruption stay unconfirmed and are never resubmitted", async () => {
  const testService = service();
  testService.store.set(`rocket_join_${id}`, JSON.stringify({ id, input, status: "running", updatedAt: new Date().toISOString(), results: [] }));
  testService.advance();
  assert.equal((await testService.api.start(input, id)).status, "uncertain");
  assert.deepEqual(testService.counts(), { prepared: 0, joined: 0 });
});

test("input validation and both routes protect the independent join API", () => {
  assert.deepEqual(normalizeRocketInput({ invite: "https://discord.gg/sample-server", amount: 3, duration: 3 }), { invite: "sample-server", amount: 3, duration: 3 });
  for (const change of [{ amount: 0 }, { amount: 501 }, { amount: 1.5 }, { duration: 2 }, { invite: "https://other.example/invite" }]) assert.throws(() => normalizeRocketInput({ ...input, ...change }));
  const routes = []; const requireSession = () => {};
  registerRocketRoutes({ post: (...args) => routes.push(args), get: (...args) => routes.push(args) }, { requireSession, service: {} });
  assert.deepEqual(routes.map(route => [route[0], route[1]]), [["/api/rocket/joins", requireSession], ["/api/rocket/joins/:id", requireSession]]);
});

test("the production Rocket adapter uses Humanizer headers and retains complete Boost Stock lines", () => {
  const node = ast.statements.find(node => ts.isVariableStatement(node) && node.declarationList.declarations.some(declaration => declaration.name.getText(ast) === "rocketService"));
  const adapter = node.getText(ast);
  assert.match(adapter, /send: sendHumanizerDiscordRequest/);
  assert.match(adapter, /withGatewaySession: runWithHumanizerGatewaySession/);
  assert.match(adapter, /extractDcordApiToken\(removeBoostTokenTwoFactor\(token\)\)/);
  assert.doesNotMatch(adapter, /saveBoostTokenStock|processDcordBoostOrder|runDcordBoostToken|salta7Client/);
  const headerScope = { Buffer, createDiscordGatewayIdentityProperties: () => ({ browser_user_agent: "test-agent", system_locale: "en-US" }) };
  vm.runInNewContext(fn("getHumanizerDiscordClientHeaders") + ";this.headers = getHumanizerDiscordClientHeaders('token', {buildNumber: 123, fingerprint: 'fingerprint', installationId: 'installation'});", headerScope);
  assert.equal(headerScope.headers["X-Fingerprint"], "fingerprint");
  assert.equal(headerScope.headers["X-Installation-ID"], "installation");
  assert.equal(JSON.parse(Buffer.from(headerScope.headers["X-Super-Properties"], "base64")).client_build_number, 123);
});
