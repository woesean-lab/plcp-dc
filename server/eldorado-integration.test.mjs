import test from "node:test";
import { integrationKeyHash } from "./eldorado-integration-settings.mjs";
import assert from "node:assert/strict";
import { registerEldoradoIntegration, integrationRequestHash, buildEldoradoDeliveryMessage } from "./eldorado-integration.mjs";
const externalId = "eldorado-test-1";
const key = "a".repeat(40);
const payload = { externalId, kind: "boosts", amount: 14, invite: "https://discord.gg/customer", settings: { duration: 1 } };
function fixture({ screening = "closed", validationError } = {}) {
  const routes = new Map(), records = new Map(), orders = new Map();
  let creates = 0, creationRequest, rejectInvite = false, failCreate = false, shortage = null;
  const app = { get: (path, ...handlers) => routes.set(`GET ${path}`, handlers), post: (path, ...handlers) => routes.set(`POST ${path}`, handlers) };
  const pool = { query: async (sql, args) => {
    if (sql.startsWith("SELECT payload")) return { rows: orders.has(args[0]) ? [{ payload: orders.get(args[0]) }] : [] };
    if (sql.startsWith("SELECT *")) return { rows: records.has(args[0]) ? [records.get(args[0])] : [] };
    if (sql.startsWith("INSERT")) {
      if (records.has(args[0])) return { rows: [] };
      const row = { external_id: args[0], uniqid: args[1], kind: args[2], amount: args[3], request_hash: args[4], state: args[5] || "creating" };
      records.set(args[0], row); return { rows: [row] };
    }
    if (sql.includes("AND state='blocked_stock'")) {
      const row = records.get(args[0]);
      if (!row || row.state !== 'blocked_stock' || row.request_hash !== args[1]) return { rows: [] };
      const updated = { ...row, state: 'creating', error: '' };
      records.set(args[0], updated); return { rows: [updated] };
    }
    if (sql.startsWith("UPDATE")) {
      const row = records.get(args[0]);
      records.set(args[0], { ...row, state: args[1] || 'created', error: args[2] || '' });
      return { rows: [] };
    }
    throw new Error("Unexpected SQL");
  } };
  const create = async (req, res, next) => {
    creates++; creationRequest = req;
    if (failCreate) return next(new Error("Provider disconnected"));
    if (shortage) return res.status(409).json(shortage);
    const order = { uniqid: req.integrationOrderId, provider: req.body.service ? "community" : "dcord", amount: req.body.amount, categoryAllocations: req.body.categoryAllocations, duration: req.body.duration, boostStockPool: req.body.boostStockPool, rotatingDurationDays: req.body.rotatingDurationDays, added: 0, status: "PROCESS", secretToken: "never-expose", dcordResults: [{ token: "never-expose" }], serverId: "guild" };
    orders.set(order.uniqid, order); res.json({ uniqid: order.uniqid });
  };
  registerEldoradoIntegration(app, { pool, readSettings: async () => ({ key_hash: integrationKeyHash(key), public_base: "https://dc.example.test" }), createMembers: create, createBoosts: create, recoverBoost: async value => value, getCatalog: async () => ({ categories: [] }), validateInvite: async () => { if (validationError) throw validationError; if (rejectInvite) throw Object.assign(new Error("New invite required"), { statusCode: 409, code: "join_application" }); return { screening }; } });
  const call = async (method, path, body = payload, authorization = `Bearer ${key}`) => {
    const req = Object.assign(Object.create({ protocol: "https", get() { return "dc.example.test"; } }), { headers: { authorization }, body, params: { externalId } });
    const res = { statusCode: 200, set() { return this; }, status(value) { this.statusCode = value; return this; }, json(value) { this.body = value; return this; } };
    const handlers = routes.get(`${method} /api/integrations/eldorado${path}`);
    let accepted = false;
    await handlers[0](req, res, () => { accepted = true; });
    if (accepted) await handlers[1](req, res, error => { throw error; });
    return res;
  };
  return { call, records, orders, get creationRequest() { return creationRequest; }, get creates() { return creates; }, reject: () => { rejectInvite = true; }, fail: () => { failCreate = true; }, stock: value => { shortage = value; } };
}

const members = { ...payload, kind: 'members', amount: 1500, settings: { service: 'COMMUNITY-OFFLINE', categoryId: 'offline' } };
test('Members integration forwards the selected Directly service', async () => {
  for (const directJoinProvider of ['salta7', 'dcord']) {
    const f = fixture();
    await f.call('POST', '/orders', { ...members, settings: { ...members.settings, joinMethod: 'directly', directJoinProvider } });
    assert.equal(f.creationRequest.body.directJoinProvider, directJoinProvider);
    assert.equal(f.creationRequest.body.joinMethod, 'directly');
  }
});
test('1500 requested with 1000 available reports a definite shortage and resumes only the same claim', async () => {
  const f = fixture(); f.stock({ message: 'Only 1000 OAuth Offline members are currently available.' });
  const first = (await f.call('POST', '/orders', members)).body;
  assert.equal(first.status, 'INSUFFICIENT_STOCK');
  assert.equal(first.orderCreated, false); assert.equal(first.retryable, true);
  assert.deepEqual(first.stock, { required: 1500, available: 1000, scope: 'order' });
  assert.equal(f.orders.size, 0); assert.equal(f.creates, 1);
  assert.deepEqual((await f.call('GET', '/orders/:externalId')).body, first);
  assert.equal(f.creates, 1);
  assert.equal((await f.call('POST', '/orders', { ...members, amount: 1000 })).statusCode, 409);
  f.stock(null);
  const results = await Promise.all([f.call('POST', '/orders', members), f.call('POST', '/orders', members)]);
  assert.equal(f.creates, 2); assert.equal(f.orders.size, 1);
  assert.ok(results.every(result => result.body.uniqid === first.uniqid));
  assert.equal((await f.call('GET', '/orders/:externalId')).body.status, 'PROCESS');
  await f.call('POST', '/orders', members); assert.equal(f.creates, 2);
});

test('ongoing shortages never reserve member stock or expose category names and arbitrary errors', async () => {
  const f = fixture(); f.stock({ message: 'Only 1000 private-category-name members are currently available.' });
  const body = { ...members, settings: { ...members.settings, categoryAllocations: [{ categoryId: 'a', amount: 500 }, { categoryId: 'b', amount: 1000 }] } };
  const first = (await f.call('POST', '/orders', body)).body;
  const second = (await f.call('POST', '/orders', body)).body;
  assert.equal(first.uniqid, second.uniqid); assert.equal(second.stock.scope, 'category');
  assert.equal(JSON.stringify(second).includes('private-category'), false); assert.equal(f.orders.size, 0);
  f.stock({ message: 'unknown private upstream error' });
  const review = (await f.call('POST', '/orders', body)).body;
  assert.equal(review.status, 'REVIEW'); assert.equal(review.retryable, undefined);
  await f.call('POST', '/orders', body); assert.equal(f.creates, 3);
});

test('a persisted order overrides a stale stock rejection and cannot be submitted again', async () => {
  const f = fixture(); f.stock({ message: 'Only 1000 OAuth Offline members are currently available.' });
  const first = (await f.call('POST', '/orders', members)).body;
  f.orders.set(first.uniqid, { uniqid: first.uniqid, provider: 'community', amount: 1500, added: 0, status: 'WAITING' });
  assert.equal((await f.call('POST', '/orders', members)).body.status, 'WAITING');
  assert.equal(f.creates, 1);
});

test('capacity rejection has no invented available count and is limited to Members', async () => {
  const f = fixture(); f.stock({ message: 'No enabled bot has enough OAuth-authorized stock for this order. Run Sync in Settings > Bots first.' });
  const result = (await f.call('POST', '/orders', members)).body;
  assert.equal(result.failureCode, 'bot_capacity'); assert.equal(result.stock.available, undefined);
  const boost = fixture(); boost.stock({ message: 'Only 1000 Offline members are currently available.' });
  assert.equal((await boost.call('POST', '/orders')).body.status, 'REVIEW');
});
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
  assert.deepEqual(result.body.capabilities.boostProviders, ["dcord", "salta7", "boostspanel"]);
  assert.deepEqual(result.body.boostProviders, [
    { id: "dcord", name: "Dcord" },
    { id: "salta7", name: "Salta7" },
    { id: "boostspanel", name: "BoostsPanel" }
  ]);
});

test("BoostsPanel regular orders forward the selected provider and reuse the same external order on retry", async () => {
  for (const duration of [1, 3]) {
    const f = fixture();
    const request = { ...payload, settings: { duration, boostProvider: "boostspanel", boostStockPool: "regular" } };
    const first = await f.call("POST", "/orders", request);
    assert.equal(first.statusCode, 200);
    assert.equal(first.body.status, "PROCESS");
    assert.equal(first.body.boostStockPool, "regular");
    assert.equal(f.creationRequest.body.boostProvider, "boostspanel");
    assert.equal(f.creationRequest.body.duration, duration);
    assert.equal(f.creationRequest.body.allowMembershipScreening, false);
    assert.equal(f.creationRequest.integrationOrderId, first.body.uniqid);
    assert.equal((await f.call("POST", "/orders", request)).body.uniqid, first.body.uniqid);
    assert.deepEqual((await f.call("GET", "/orders/:externalId")).body, first.body);
    assert.equal(f.creates, 1);
    assert.doesNotMatch(JSON.stringify(first.body), /never-expose/);
  }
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


test("unavailable screening validation returns a retryable error without claiming or creating an order", async () => {
  const f = fixture({ validationError: Object.assign(new Error("Could not verify join application settings"), { statusCode: 503, code: "screening_unavailable" }) });
  for (const path of ["/validate", "/orders", "/orders"]) {
    const result = await f.call("POST", path);
    assert.equal(result.statusCode, 503);
    assert.equal(result.body.code, "screening_unavailable");
    assert.equal(result.body.ok, undefined);
  }
  assert.equal(f.records.size, 0);
  assert.equal(f.orders.size, 0);
  assert.equal(f.creates, 0);
});


test('Rotating duration capability, presets and custom days reach the persisted Boost order', async () => {
  assert.equal((await fixture().call('GET', '/catalog')).body.capabilities.rotatingDurationDays, true);
  for (const days of [7, 14, 30, 45, 87, undefined]) {
    const f = fixture();
    const request = { ...payload, settings: { duration: 1, boostProvider: 'salta7', boostStockPool: 'rotating', ...(days === undefined ? {} : { rotatingDurationDays: days }) } };
    const first = await f.call('POST', '/orders', request);
    assert.equal(first.statusCode, 200);
    assert.equal(f.creationRequest.body.rotatingDurationDays, days ?? 30);
    assert.equal(first.body.rotatingDurationDays, days ?? 30);
    assert.match(first.body.deliveryMessage, new RegExp('\\(' + (days ?? 30) + ' days\\)'));
    assert.equal((await f.call('GET', '/orders/:externalId')).body.rotatingDurationDays, days ?? 30);
    await f.call('POST', '/orders', request);
    assert.equal(f.creates, 1);
    assert.equal((await f.call('POST', '/orders', { ...request, settings: { ...request.settings, rotatingDurationDays: days === 7 ? 14 : 7 } })).statusCode, 409);
    assert.equal(f.creates, 1);
  }
});

test('invalid Rotating days cannot reserve an integration claim or create an order', async () => {
  for (const days of [6, 88, 7.5, '7', '', 0]) {
    const f = fixture();
    const result = await f.call('POST', '/orders', { ...payload, settings: { duration: 1, boostStockPool: 'rotating', rotatingDurationDays: days } });
    assert.equal(result.statusCode, 400);
    assert.equal(f.records.size, 0); assert.equal(f.creates, 0);
  }
});

test('Regular Boosts ignore stale rotating days and retain monthly delivery text', async () => {
  const f = fixture();
  const result = await f.call('POST', '/orders', { ...payload, settings: { duration: 3, boostStockPool: 'regular', rotatingDurationDays: 7 } });
  assert.equal(Object.hasOwn(f.creationRequest.body, 'rotatingDurationDays'), false);
  assert.equal(Object.hasOwn(result.body, 'rotatingDurationDays'), false);
  assert.match(result.body.deliveryMessage, /3 months/);
});


test('unsupported Rotating provider/month combinations are rejected before the durable claim', async () => {
  for (const settings of [{duration:3,boostProvider:'salta7'}, {duration:1,boostProvider:'dcord'}, {duration:1,boostProvider:'boostspanel'}]) {
    const f=fixture(); const result=await f.call('POST','/orders',{...payload,settings:{...settings,boostStockPool:'rotating',rotatingDurationDays:7}});
    assert.equal(result.statusCode,400);assert.equal(f.records.size,0);assert.equal(f.creates,0);
  }
});
