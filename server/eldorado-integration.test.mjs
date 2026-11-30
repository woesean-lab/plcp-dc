import test from "node:test";
import { integrationKeyHash } from "./eldorado-integration-settings.mjs";
import assert from "node:assert/strict";
import { registerEldoradoIntegration, integrationRequestHash, buildEldoradoDeliveryMessage } from "./eldorado-integration.mjs";
const externalId = "eldorado-test-1";
const key = "a".repeat(40);
const payload = { externalId, kind: "boosts", amount: 14, invite: "https://discord.gg/customer", settings: { duration: 1 } };
function fixture({ withSolarix = false, configured = true, failSolarix = false } = {}) {
  const routes = new Map(), records = new Map(), orders = new Map(), receipts = new Map();
  let creates = 0, creationRequest, rejectInvite = false, failCreate = false, solarixStarts = 0;
  const solarix = withSolarix ? {
    config: async () => ({ configured, slug: "never-expose", secretSuffix: "never-expose" }),
    start: async input => {
      solarixStarts++;
      if (failSolarix) throw new Error("never-expose");
      const receipt = { id: input.requestId, input, status: "running" };
      receipts.set(input.requestId, receipt);
      return receipt;
    },
    read: async id => {
      if (!receipts.has(id)) throw new Error("never-expose");
      return receipts.get(id);
    },
  } : undefined;
  const app = { get: (path, ...handlers) => routes.set(`GET ${path}`, handlers), post: (path, ...handlers) => routes.set(`POST ${path}`, handlers) };
  const pool = { query: async (sql, args) => {
    if (sql.startsWith("SELECT payload")) return { rows: orders.has(args[0]) ? [{ payload: orders.get(args[0]) }] : [] };
    if (sql.startsWith("SELECT *")) return { rows: records.has(args[0]) ? [records.get(args[0])] : [] };
    if (sql.startsWith("INSERT")) {
      if (records.has(args[0])) return { rows: [] };
      const row = { external_id: args[0], uniqid: args[1], kind: args[2], amount: args[3], request_hash: args[4], state: args[5] || "creating" };
      records.set(args[0], row); return { rows: [row] };
    }
    if (sql.startsWith("UPDATE")) return { rows: [] };
    throw new Error("Unexpected SQL");
  } };
  const create = async (req, res, next) => {
    creates++; creationRequest = req;
    if (failCreate) return next(new Error("Provider disconnected"));
    const order = { uniqid: req.integrationOrderId, provider: req.body.service ? "community" : "dcord", amount: req.body.amount, categoryAllocations: req.body.categoryAllocations, duration: req.body.duration, added: 0, status: "PROCESS", secretToken: "never-expose", dcordResults: [{ token: "never-expose" }], serverId: "guild" };
    orders.set(order.uniqid, order); res.json({ uniqid: order.uniqid });
  };
  registerEldoradoIntegration(app, { pool, solarix, readSettings: async () => ({ key_hash: integrationKeyHash(key), public_base: "https://dc.example.test" }), createMembers: create, createBoosts: create, recoverBoost: async value => value, getCatalog: async () => ({ categories: [] }), validateInvite: async () => { if (rejectInvite) throw Object.assign(new Error("New invite required"), { statusCode: 409, code: "join_application" }); } });
  const call = async (method, path, body = payload, authorization = `Bearer ${key}`) => {
    const req = Object.assign(Object.create({ protocol: "https", get() { return "dc.example.test"; } }), { headers: { authorization }, body, params: { externalId } });
    const res = { statusCode: 200, set() { return this; }, status(value) { this.statusCode = value; return this; }, json(value) { this.body = value; return this; } };
    const handlers = routes.get(`${method} /api/integrations/eldorado${path}`);
    let accepted = false;
    await handlers[0](req, res, () => { accepted = true; });
    if (accepted) await handlers[1](req, res, error => { throw error; });
    return res;
  };
  return { call, records, orders, receipts, get solarixStarts() { return solarixStarts; }, get creationRequest() { return creationRequest; }, get creates() { return creates; }, reject: () => { rejectInvite = true; }, fail: () => { failCreate = true; } };
}
test("API access rejects missing or incorrect keys before touching orders", async () => {
  const f = fixture();
  for (const auth of ["", "Bearer wrong", `Bearer ${"b".repeat(40)}`]) assert.equal((await f.call("POST", "/orders", payload, auth)).statusCode, 401);
  assert.equal(f.creates, 0);
});
test("concurrent duplicate requests create a single order and never expose tokens", async () => {
  const f = fixture(); await Promise.all([f.call("POST", "/orders"), f.call("POST", "/orders")]);
  const result = await f.call("GET", "/orders/:externalId");
  assert.equal(f.creates, 1);
  assert.equal(result.body.externalId, externalId);
  assert.equal(result.body.amount, 14);
  assert.equal(JSON.stringify(result.body).includes("never-expose"), false);
  assert.match(result.body.deliveryMessage, /https:\/\/dc.example.test\/monitor\//);
  assert.equal((await f.call("POST", "/orders", { ...payload, amount: 28 })).statusCode, 409);
  assert.equal(f.creates, 1);
});
test("join application warnings reserve no order and return a machine-readable code", async () => {
  const f = fixture(); f.reject();
  const result = await f.call("POST", "/orders");
  assert.equal(result.statusCode, 409);
  assert.equal(result.body.code, "join_application");
  assert.equal(f.records.size, 0);
  assert.equal(f.creates, 0);
});
test("unconfirmed creation stays reviewable and retries cannot consume stock again", async () => {
  const f = fixture(); f.fail();
  assert.equal((await f.call("POST", "/orders")).body.status, "REVIEW");
  assert.equal((await f.call("POST", "/orders")).body.status, "REVIEW");
  assert.equal(f.creates, 1);
});
test("partial and completed boost status follow the same original order", async () => {
  const f = fixture(); const created = await f.call("POST", "/orders");
  const remote = f.orders.get(created.body.uniqid);
  Object.assign(remote, { added: 8, status: "PARTIAL" });
  assert.equal((await f.call("GET", "/orders/:externalId")).body.added, 8);
  Object.assign(remote, { added: 14, status: "COMPLETED" });
  assert.equal((await f.call("GET", "/orders/:externalId")).body.status, "COMPLETED");
  assert.equal(f.creates, 1);
});
test("delivery templates include monitor and bot instructions and JSON key order does not alter idempotency", () => {
  const message = buildEldoradoDeliveryMessage({ uniqid: "x", provider: "community", amount: 50, joinMethod: "create_invite", botInvite: "https://discord.com/oauth2/authorize?client_id=bot", delay: 30 }, "https://dc.example.test");
  assert.match(message, /Add Bot/); assert.match(message, /Create Invite/); assert.match(message, /monitor\/x/);
  assert.equal(integrationRequestHash({ b: 2, a: { x: 1, y: 2 } }), integrationRequestHash({ a: { y: 2, x: 1 }, b: 2 }));
});

test("integration forwards multiple categories, reports the distribution and preserves Express request context", async () => {
  const f = fixture();
  const categoryAllocations = [{ categoryId: "a", amount: 5 }, { categoryId: "b", amount: 9 }];
  const body = { ...payload, kind: "members", settings: { service: "COMMUNITY-ONLINE", categoryAllocations } };
  assert.equal((await f.call("GET", "/catalog")).body.capabilities.categoryAllocations, true);
  const result = await f.call("POST", "/orders", body);
  assert.equal(result.body.status, "PROCESS"); assert.deepEqual(result.body.categoryAllocations, categoryAllocations);
  assert.deepEqual(f.creationRequest.body.categoryAllocations, categoryAllocations);
  assert.equal(f.creationRequest.body.categoryId, "a"); assert.equal(f.creationRequest.protocol, "https"); assert.equal(f.creationRequest.get("host"), "dc.example.test");
  assert.deepEqual((await f.call("GET", "/orders/:externalId")).body.categoryAllocations, categoryAllocations);
  await f.call("POST", "/orders", body); assert.equal(f.creates, 1);
});
test("invalid category allocations reserve nothing and never create an order", async () => {
  for (const categoryAllocations of [[], [{categoryId:"a",amount:13}], [{categoryId:"a",amount:7},{categoryId:"a",amount:7}], [{categoryId:"a",amount:14.5}], [{categoryId:"",amount:14}]]) {
    const f = fixture();const result = await f.call("POST", "/orders", {...payload,kind:"members",settings:{service:"COMMUNITY-ONLINE",categoryAllocations}});
    assert.equal(result.statusCode,400);assert.equal(f.creates,0);assert.equal(f.records.size,0);
  }
});

test("Solarix catalog reports support and configuration without connection secrets", async () => {
  const legacy = await fixture().call("GET", "/catalog");
  assert.deepEqual(legacy.body.capabilities.boostProviders, ["salta7", "dcord"]);
  const result = await fixture({ withSolarix: true }).call("GET", "/catalog");
  assert.ok(result.body.capabilities.boostProviders.includes("solarix"));
  assert.deepEqual(result.body.boostProviders.find(item => item.id === "solarix"), { id: "solarix", configured: true });
  assert.equal(JSON.stringify(result.body).includes("never-expose"), false);
});

test("Solarix routes to its existing service once, preserving duration and boost counts", async () => {
  for (const duration of [1, 3]) {
    const f = fixture({ withSolarix: true });
    const body = { ...payload, settings: { duration, boostProvider: "solarix" } };
    await Promise.all([f.call("POST", "/orders", body), f.call("POST", "/orders", body)]);
    const running = (await f.call("GET", "/orders/:externalId")).body;
    assert.equal(f.solarixStarts, 1); assert.equal(f.creates, 0);
    assert.equal(running.status, "PROCESS"); assert.equal(running.boostProvider, "solarix");
    const receipt = f.receipts.get(running.uniqid);
    assert.deepEqual(receipt.input, { requestId: running.uniqid, invite: payload.invite, amount: 14, duration: `${duration}m` });
    Object.assign(receipt, { status: "completed", result: { boosted: 14, countUnit: "boosts", guildId: "guild" } });
    const completed = (await f.call("POST", "/orders", body)).body;
    assert.equal(completed.status, "COMPLETED"); assert.equal(completed.added, 14);
    assert.equal(completed.serverId, "guild"); assert.match(completed.deliveryMessage, new RegExp(`${duration} month`));
    assert.equal(completed.deliveryMessage.includes("/monitor/"), false);
    assert.equal(f.solarixStarts, 1); assert.equal(f.creates, 0);
  }
});

test("Solarix partial, uncertain and malformed receipts require review without another submission", async () => {
  const body = { ...payload, settings: { duration: 1, boostProvider: "solarix" } };
  for (const [status, result, failureCode, added] of [
    ["completed", { boosted: 6, countUnit: "boosts" }, "solarix_partial", 6],
    ["uncertain", undefined, "solarix_unconfirmed", 0],
    ["failed", undefined, "solarix_failed", 0],
    ["completed", { boosted: 7, countUnit: "accounts" }, "solarix_unconfirmed", 0],
    ["completed", { boosted: 16, countUnit: "boosts" }, "solarix_unconfirmed", 0],
  ]) {
    const f = fixture({ withSolarix: true });
    const created = await f.call("POST", "/orders", body);
    Object.assign(f.receipts.get(created.body.uniqid), { status, result, message: "never-expose" });
    for (const response of [await f.call("GET", "/orders/:externalId"), await f.call("POST", "/orders", body)]) {
      assert.equal(response.body.status, "REVIEW"); assert.equal(response.body.failureCode, failureCode);
      assert.equal(response.body.added, added); assert.equal(response.body.deliveryMessage, "");
      assert.equal(JSON.stringify(response.body).includes("never-expose"), false);
    }
    assert.equal(f.solarixStarts, 1); assert.equal(f.creates, 0);
  }
});

test("Solarix unsupported, unconfigured or invalid requests reserve nothing", async () => {
  const body = { ...payload, settings: { duration: 1, boostProvider: "solarix" } };
  for (const options of [{}, { withSolarix: true, configured: false }]) {
    const f = fixture(options);
    assert.equal((await f.call("POST", "/orders", body)).statusCode, 409);
    assert.equal(f.records.size, 0); assert.equal(f.creates, 0); assert.equal(f.solarixStarts, 0);
  }
  for (const invalid of [{ ...body, amount: 15 }, { ...body, amount: 1002 }, { ...body, settings: { ...body.settings, duration: 2 } }, { ...body, settings: { ...body.settings, boostProvider: "typo" } }]) {
    const f = fixture({ withSolarix: true });
    assert.equal((await f.call("POST", "/orders", invalid)).statusCode, 400);
    assert.equal(f.records.size, 0); assert.equal(f.creates, 0); assert.equal(f.solarixStarts, 0);
  }
});

test("Solarix interruption after the integration claim can never fall back or resubmit", async () => {
  const f = fixture({ withSolarix: true, failSolarix: true });
  const body = { ...payload, settings: { duration: 1, boostProvider: "solarix" } };
  assert.equal((await f.call("POST", "/orders", body)).body.status, "REVIEW");
  assert.equal(f.records.get(externalId).state, "solarix");
  assert.equal((await f.call("POST", "/orders", body)).body.failureCode, "solarix_unconfirmed");
  assert.equal((await f.call("GET", "/orders/:externalId")).body.status, "REVIEW");
  assert.equal(f.solarixStarts, 1); assert.equal(f.creates, 0);
});
