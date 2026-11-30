import test from "node:test";
import { BOOST_SERVICES } from "../shared/boost-providers.mjs";
import { integrationKeyHash } from "./eldorado-integration-settings.mjs";
import assert from "node:assert/strict";
import { registerEldoradoIntegration, integrationRequestHash, buildEldoradoDeliveryMessage } from "./eldorado-integration.mjs";
const externalId = "eldorado-test-1";
const key = "a".repeat(40);
const payload = { externalId, kind: "boosts", amount: 14, invite: "https://discord.gg/customer", settings: { duration: 1 } };
function fixture({ screening } = {}) {
  const routes = new Map(), records = new Map(), orders = new Map();
  let creates = 0, creationRequest, rejectInvite = false, failCreate = false;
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
  registerEldoradoIntegration(app, { pool, readSettings: async () => ({ key_hash: integrationKeyHash(key), public_base: "https://dc.example.test" }), createMembers: create, createBoosts: create, recoverBoost: async value => value, getCatalog: async () => ({ categories: [] }), validateInvite: async () => { if (rejectInvite) throw Object.assign(new Error("New invite required"), { statusCode: 409, code: "join_application" }); return { screening }; } });
  const call = async (method, path, body = payload, authorization = `Bearer ${key}`) => {
    const req = Object.assign(Object.create({ protocol: "https", get() { return "dc.example.test"; } }), { headers: { authorization }, body, params: { externalId } });
    const res = { statusCode: 200, set() { return this; }, status(value) { this.statusCode = value; return this; }, json(value) { this.body = value; return this; } };
    const handlers = routes.get(`${method} /api/integrations/eldorado${path}`);
    let accepted = false;
    await handlers[0](req, res, () => { accepted = true; });
    if (accepted) await handlers[1](req, res, error => { throw error; });
    return res;
  };
  return { call, records, orders, get creationRequest() { return creationRequest; }, get creates() { return creates; }, reject: () => { rejectInvite = true; }, fail: () => { failCreate = true; } };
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

test("integration catalog offers only the supported boost providers", async () => {
  const result = await fixture().call("GET", "/catalog");
  assert.deepEqual(result.body.capabilities.boostProviders, BOOST_SERVICES.map(service => service.id));
  assert.deepEqual(result.body.boostProviders, BOOST_SERVICES);
  assert.deepEqual(result.body.boostProviders.map(service => service.name), ["Dcord", "Salta7"]);
});

test("removed and unknown boost providers cannot reserve or submit an order", async () => {
  for (const boostProvider of ["solarix", "rocket", "unknown"]) {
    const f = fixture();
    const result = await f.call("POST", "/orders", { ...payload, settings: { duration: 1, boostProvider } });
    assert.equal(result.statusCode, 400);
    assert.equal(f.records.size, 0);
    assert.equal(f.creates, 0);
  }
});

test("legacy provider records stay reviewable without falling back or submitting again", async () => {
  const f = fixture();
  const legacySettings = { ...payload.settings, boostProvider: "solarix" };
  const record = { external_id: externalId, uniqid: "legacy-provider-order", kind: "boosts", amount: payload.amount,
    request_hash: integrationRequestHash({ kind: payload.kind, invite: payload.invite, amount: payload.amount, settings: legacySettings }), state: "solarix" };
  f.records.set(externalId, record);
  assert.equal((await f.call("GET", "/orders/:externalId")).body.status, "REVIEW");
  assert.equal((await f.call("POST", "/orders", { ...payload, settings: legacySettings })).statusCode, 400);
  assert.equal((await f.call("POST", "/orders")).statusCode, 409);
  assert.equal(f.creates, 0);
  assert.equal(f.records.get(externalId), record);
});


test("unknown screening is reported honestly and the original Boost order is created once", async () => {
 const f=fixture({screening:"unknown"});const checked=await f.call("POST","/validate");assert.equal(checked.body.ok,true);assert.equal(checked.body.screening,"unknown");
 await f.call("POST","/orders");await f.call("POST","/orders");assert.equal(f.creates,1);assert.equal((await f.call("GET","/orders/:externalId")).body.status,"PROCESS");
});
