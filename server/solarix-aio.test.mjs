import test from "node:test";
import assert from "node:assert/strict";
import { createSolarixClient, createSolarixService, normalizeSolarixDelivery, normalizeSolarixResult, registerSolarixRoutes, solarixSignature } from "./solarix-aio.mjs";
import { createSolarixOrderBinding } from "./solarix-order-binding.mjs";

const timestamp = 1795683600000;
const credentials = { slug: "my-integration", secret: "test-only-signing-secret-1234" };
const id = "a1b2c3d4-1234-4abc-8def-123456789abc";
const input = { invite: "sample-invite", amount: 10, duration: "1m" };
const stock = { tiers: [{ duration: "1m", tokens: 60, boosts: 120 }, { duration: "3m", tokens: 20, boosts: 40 }] };
const result = { orderId: "provider-order", orderRef: id, guildId: "123456789012345678", guildName: "Sample server", boosted: 4, failed: 1 };
function signed(payload, { secret = credentials.secret, at = timestamp, signature, status = 200 } = {}) {
  const raw = JSON.stringify(payload), time = String(Math.floor(at / 1000));
  return new Response(raw, { status, headers: { "Content-Type": "application/json", "X-Timestamp": time, "X-Signature": signature ?? solarixSignature(secret, time, raw) } });
}
function storage() {
  const values = new Map([["solarix_aio_config", JSON.stringify(credentials)]]);
  return { values, load: async key => values.get(key) || null, save: async (key, value) => values.set(key, value), claim: async (key, value) => { if (values.has(key)) return false; values.set(key, value); return true; }, remove: async key => values.delete(key) };
}
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }

test("GET stock signs an empty body; POST sends only delivery fields and its stable reference", async () => {
  const calls = [];
  const api = createSolarixClient({ credentials, now: () => timestamp, fetch: async (url, init) => { calls.push({ url, ...init }); return signed(url.endsWith("/stock") ? stock : result); } });
  assert.equal((await api.stock()).tiers[0].boosts, 120);
  assert.equal(calls[0].method, "GET"); assert.equal(calls[0].body, undefined);
  assert.equal(calls[0].headers["X-Signature"], solarixSignature(credentials.secret, String(timestamp / 1000), ""));
  const response = await api.submit({ ...input, tokens: ["private-token"], proxy: "private-proxy" }, id);
  assert.equal(response.boosted, 8); assert.equal(response.failed, 2);
  assert.deepEqual(JSON.parse(calls[1].body), { ...input, order_ref: id });
  assert.equal(calls[1].headers["X-Signature"], solarixSignature(credentials.secret, String(timestamp / 1000), calls[1].body));
  assert.equal(calls[1].redirect, "error");
  assert.equal(calls[1].url, "https://api.solarixaio.com/tools/public/boost-bot/orders/my-integration");
});

test("validation rejects odd/oversized boosts and unsupported durations before any delivery", () => {
  for (const patch of [{ amount: 3 }, { amount: 0 }, { amount: 1002 }, { amount: "10" }, { duration: "30d" }, { invite: "https://example.com/steal" }]) assert.throws(() => normalizeSolarixDelivery({ ...input, ...patch }), { statusCode: 400 });
  assert.deepEqual(normalizeSolarixDelivery({ ...input, invite: "https://discord.gg/sample-invite" }), input);
});

test("two requested boosts are sent as amount 2; one returned account becomes two delivered boosts", async () => {
  let body;
  const api = createSolarixClient({ credentials, now: () => timestamp, fetch: async (_url, init) => { body = JSON.parse(init.body); return signed({ ...result, boosted: 1, failed: 0 }); } });
  const value = await api.submit({ ...input, amount: 2 }, id);
  assert.equal(body.amount, 2);
  assert.equal(value.boosted, 2);
  assert.equal(value.successfulAccounts, 1);
  assert.equal(value.countUnit, "boosts");
});

test("old saved account counters are converted on read without resubmission or double conversion", async () => {
  const store = storage();
  store.values.set(`solarix_aio_delivery_${id}`, JSON.stringify({ id, input: { ...input, amount: 2 }, status: "completed", result: { ...result, boosted: 1, failed: 0 } }));
  const service = createSolarixService({ ...store, fetch: () => { throw Error("Must never resubmit"); } });
  const first = await service.read(id);
  assert.equal(first.result.boosted, 2);
  assert.equal(first.result.successfulAccounts, 1);
  assert.deepEqual(await service.read(id), first);
  store.values.set(`solarix_aio_delivery_${id}`, JSON.stringify(first));
  assert.deepEqual(await service.read(id), first);
  assert.deepEqual(await service.start({ ...input, amount: 2, requestId: id }), first);
});

test("unsigned, tampered or expired responses and mismatched results remain uncertain", async () => {
  for (const options of [{ signature: "0".repeat(64) }, { at: timestamp - 301000 }, { secret: "wrong" }]) {
    const api = createSolarixClient({ credentials, now: () => timestamp, fetch: async () => signed(result, options) });
    await assert.rejects(api.submit(input, id), { uncertain: true });
  }
  for (const patch of [{ orderRef: "different" }, { boosted: 6, failed: 0 }, { boosted: -1, failed: 11 }, { guildId: "wrong" }, { failed: -1 }, { failed: 1.5 }, { failed: Number.MAX_SAFE_INTEGER + 1 }, { failed: undefined }, { boosted: undefined }]) {
    const api = createSolarixClient({ credentials, now: () => timestamp, fetch: async () => signed({ ...result, ...patch }) });
    await assert.rejects(api.submit(input, id), { uncertain: true });
  }
});

test("saved receipts distinguish a reference mismatch from unverified delivery counts", async () => {
  for (const [patch, expected] of [
    [{ orderRef: undefined }, /without an order reference/],
    [{ orderRef: "different-order" }, /a different order reference/],
    [{ guildId: undefined }, /without a valid Discord server ID/],
    [{ orderId: undefined }, /without a valid order ID/],
    [{ boosted: 10 }, /delivery counts that could not be verified/]
  ]) {
    const store = storage();
    let submissions = 0;
    const service = createSolarixService({ ...store, now: () => timestamp, fetch: async (_url, { method }) => {
      if (method === "GET") return signed(stock);
      submissions++;
      return signed({ ...result, ...patch });
    } });
    await service.start({ ...input, requestId: id });
    await service.executions.get(id);
    const receipt = await service.read(id);
    assert.equal(receipt.id, id);
    assert.equal(receipt.status, "uncertain");
    assert.match(receipt.message, expected);
    assert.equal(receipt.result, undefined);
    assert.deepEqual(await service.start({ ...input, requestId: id }), receipt);
    assert.equal(submissions, 1);
  }
});

test("pending create replies persist the order ID and a restart retrieves the signed result with GET only", async () => {
  const store = storage();
  const accepted = deferred(), originalPoll = deferred();
  const calls = [];
  let clock = timestamp;
  const providerOrderId = "65322812c9fe40a6a66b51a6";
  const statusPath = `/status/${providerOrderId}`;
  const fetch = async (url, options) => {
    calls.push({ url, ...options });
    if (url.endsWith("/stock")) return signed(stock, { at: clock });
    if (options.method === "POST") return signed({ orderId: providerOrderId, status: "pending", orderRef: id }, { at: clock });
    assert.ok(url.endsWith(statusPath));
    assert.equal(options.body, undefined);
    assert.equal(options.headers["X-Signature"], solarixSignature(credentials.secret, String(clock / 1000), ""));
    const delivery = clock === timestamp
      ? { orderId: providerOrderId, status: "processing", result: null, messages: ["sensitive provider diagnostic"] }
      : { orderId: providerOrderId, status: "completed", result: { invite: input.invite, guildId: result.guildId, guildName: result.guildName, boosted: 7, failed: 0 } };
    return signed(delivery, { at: clock });
  };
  const initial = createSolarixService({ ...store, fetch, now: () => clock, sleep: () => {
    accepted.resolve();
    return originalPoll.promise;
  } });
  await initial.start({ ...input, amount: 14, requestId: id });
  const work = initial.executions.get(id);
  await accepted.promise;
  const pending = await initial.read(id);
  assert.equal(pending.status, "running");
  assert.equal(pending.providerOrderId, providerOrderId);
  assert.doesNotMatch(JSON.stringify(pending), /sensitive provider diagnostic/);
  assert.equal(calls.length, 3, "reads during the polling interval reuse the saved receipt");

  clock += 5_000;
  const restarted = createSolarixService({ ...store, fetch, now: () => clock });
  const finished = await restarted.read(id);
  assert.equal(finished.status, "completed");
  assert.equal(finished.result.boosted, 14);
  assert.equal(finished.result.countUnit, "boosts");
  assert.equal(finished.result.successfulAccounts, 7);
  originalPoll.resolve();
  await work;
  assert.deepEqual(await restarted.start({ ...input, amount: 14, requestId: id }), finished);
  assert.deepEqual(calls.map(call => call.method), ["GET", "POST", "GET", "GET"]);
});

test("the status endpoint converts partial account counts and rejects another order or invite", async () => {
  const value = { orderId: result.orderId, status: "failed", result: { invite: input.invite, guildId: result.guildId, boosted: 3, failed: 7 } };
  const api = createSolarixClient({ credentials, now: () => timestamp, fetch: async () => signed(value) });
  const delivery = await api.status(value.orderId, input);
  assert.equal(delivery.boosted, 6);
  assert.equal(delivery.failed, 14);
  assert.equal(delivery.failedAccounts, 7);
  await assert.rejects(api.status("different-order", input), /different order ID/);
  await assert.rejects(api.status(value.orderId, { ...input, invite: "different-invite" }), /different invite/);
});

test("an older 2/4 receipt is verified against the same provider order and corrected to 4/4", async () => {
  const store = storage();
  const key = `solarix_aio_delivery_${id}`;
  const startedAt = new Date(timestamp - 60_000).toISOString();
  const finishedAt = new Date(timestamp - 50_000).toISOString();
  const receipt = { id, input: { ...input, amount: 4 }, status: "completed", providerOrderId: result.orderId,
    startedAt, finishedAt, result: { orderId: result.orderId, guildId: result.guildId, boosted: 2, failed: 0, countUnit: "boosts" } };
  store.values.set(key, JSON.stringify(receipt));
  const calls = [];
  let now = timestamp;
  const service = createSolarixService({ ...store, now: () => now, fetch: async (url, init) => {
    calls.push({ url, method: init.method });
    if (calls.length === 1) return signed({ orderId: result.orderId, status: "processing", result: null });
    return signed({ orderId: result.orderId, status: "completed", result: { invite: input.invite, guildId: result.guildId, boosted: 2, failed: 0 } });
  } });
  assert.equal((await service.read(id)).result.boosted, 2);
  assert.equal((await service.read(id)).result.successfulAccounts, undefined);
  assert.equal(calls.length, 1);
  now += 5_000;
  const corrected = await service.read(id);
  assert.equal(corrected.result.boosted, 4);
  assert.equal(corrected.result.successfulAccounts, 2);
  assert.equal(corrected.startedAt, startedAt);
  assert.equal(corrected.finishedAt, finishedAt);
  assert.deepEqual(JSON.parse(store.values.get(key)), corrected);
  assert.deepEqual(await service.read(id), corrected);
  assert.ok(calls.every(call => call.method === "GET" && call.url.endsWith(`/status/${result.orderId}`)));
  assert.equal(calls.length, 2);
});

test("an old unconfirmed receipt is matched with a signed GET and the complete count is saved", async () => {
  const store = storage();
  const key = `solarix_aio_delivery_${id}`;
  const original = { id, input, status: "uncertain", startedAt: new Date(timestamp).toISOString() };
  const details = { orderRef: id, providerOrderId: result.orderId };
  store.values.set(key, JSON.stringify(original));
  const calls = [];
  const service = createSolarixService({
    ...store, now: () => timestamp,
    fetch: async (url, init) => {
      calls.push({ url, ...init });
      return signed({ orderId: result.orderId, status: "completed",
        result: { ...result, invite: input.invite, boosted: input.amount / 2, failed: 0 } });
    }
  });
  await assert.rejects(service.reconcile(id, { ...details, orderRef: "wrong-reference" }), /must match this receipt/);
  assert.equal(calls.length, 0);
  const receipt = await service.reconcile(id, details);
  assert.equal(receipt.status, "completed");
  assert.equal(receipt.result.boosted, input.amount);
  assert.equal(receipt.providerOrderId, result.orderId);
  assert.deepEqual(JSON.parse(store.values.get(key)), receipt);
  assert.deepEqual(await service.reconcile(id, details), receipt);
  assert.deepEqual(calls.map(call => call.method), ["GET"]);
  assert.ok(calls[0].url.endsWith(`/status/${details.providerOrderId}`));
});

test("an existing receipt stays unconfirmed when the signed status does not verify a full matching delivery", async () => {
  for (const [response, expected] of [
    [{ status: "pending", result: null }, /still processing/],
    [{ orderRef: "other-order" }, /different order reference/],
    [{ result: { invite: "other-invite", guildId: result.guildId, boosted: input.amount / 2, failed: 0 } }, /different invite/],
    [{ result: { invite: input.invite, guildId: result.guildId, boosted: 3, failed: 2 } }, /count does not match/]
  ]) {
    const store = storage();
    const key = `solarix_aio_delivery_${id}`;
    const previous = JSON.stringify({ id, input, status: "uncertain", startedAt: new Date(timestamp).toISOString() });
    store.values.set(key, previous);
    const service = createSolarixService({
      ...store, now: () => timestamp, fetch: async (_url, init) => {
        assert.equal(init.method, "GET");
        return signed({ orderId: result.orderId, status: "completed",
          result: { invite: input.invite, guildId: result.guildId, boosted: input.amount / 2, failed: 0 }, ...response });
      }
    });
    await assert.rejects(service.reconcile(id, { orderRef: id, providerOrderId: result.orderId }), expected);
    assert.equal(store.values.get(key), previous);
  }
});

test("provider order bindings reject duplicate or stale writes and roll back the new link", async () => {
  const key = `solarix_aio_delivery_${id}`;
  const previous = JSON.stringify({ id, input, status: "uncertain" });
  const oldKey = "solarix_aio_delivery_other";
  const priorOrder = JSON.stringify({ result: { orderId: result.orderId } });
  const bindingKey = `solarix_aio_link_${result.orderId}`;
  const values = new Map([[key, previous], [oldKey, priorOrder]]);
  const pool = { async connect() {
    const pending = new Map(values);
    function rows(...items) { return { rows: items, rowCount: items.length }; }
    return { release() {}, async query(sql, params = []) {
      if (sql === "COMMIT") for (const [name, value] of pending) values.set(name, value);
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) return rows();
      const [name, value] = params;
      if (sql.startsWith("INSERT")) {
        if (pending.has(name)) return rows();
        pending.set(name, value);
        return rows({ setting_key: name });
      }
      if (sql.includes("starts_with")) return rows(...[...pending].filter(([k]) => k.startsWith(name) && k !== value).map(([, encrypted_value]) => ({ encrypted_value })));
      if (sql.startsWith("SELECT")) return pending.has(name) ? rows({ encrypted_value: pending.get(name) }) : rows();
      assert.ok(sql.startsWith("UPDATE"));
      pending.set(name, value);
      return rows();
    } };
  } };
  const bind = createSolarixOrderBinding({ pool, encrypt: value => value, decrypt: value => value });
  const receipt = { id, input, status: "completed", providerOrderId: result.orderId };
  await assert.rejects(bind({ key, previous, receipt, checkHistory: true }), /already linked/);
  assert.equal(values.has(bindingKey), false);
  values.delete(oldKey);
  await assert.rejects(bind({ key, previous: "stale", receipt, checkHistory: true }), /receipt changed/);
  assert.equal(values.has(bindingKey), false);
  await bind({ key, previous, receipt, checkHistory: true });
  assert.equal(values.get(bindingKey), id);
  assert.deepEqual(JSON.parse(values.get(key)), receipt);
  await assert.rejects(bind({ key: oldKey, previous: priorOrder, receipt: { ...receipt, id: "other" } }), /already linked/);
});

test("reported failures are independent of delivered boosts, including a fully delivered 16/24 result", async () => {
  for (const [boosted, failed] of [[8, 12], [8, 0], [4, 12], [4, 0], [0, 12], [0, 0]]) {
    const api = createSolarixClient({ credentials, now: () => timestamp, fetch: async () => signed({ ...result, boosted, failed }) });
    const response = await api.submit({ ...input, amount: 16 }, id);
    assert.equal(response.boosted, boosted * 2);
    assert.equal(response.failed, failed * 2);
  }
});

test("a fully delivered order with extra reported failures is saved as completed and never resubmitted", async () => {
  const store = storage(); let calls = 0;
  const service = createSolarixService({ ...store, now: () => timestamp, fetch: async (_url, { method }) => {
    if (method === "GET") return signed(stock);
    calls++; return signed({ ...result, boosted: 8, failed: 12 });
  } });
  await service.start({ ...input, amount: 16, requestId: id });
  await service.executions.get(id);
  const receipt = await service.read(id);
  assert.equal(receipt.status, "completed");
  assert.equal(receipt.result.boosted, 16);
  assert.equal(receipt.result.failed, 24);
  const restarted = createSolarixService({ ...store, now: () => timestamp, fetch: () => { throw Error("Must never resubmit"); } });
  assert.deepEqual(await restarted.start({ ...input, amount: 16, requestId: id }), receipt);
  assert.equal(calls, 1);
});

test("transport failures and server errors never turn into confirmed failed boost counts", async () => {
  for (const fetch of [async () => { throw Error("network"); }, async () => signed({}, { status: 500 })]) {
    const api = createSolarixClient({ credentials, now: () => timestamp, fetch });
    await assert.rejects(api.submit(input, id), { uncertain: true });
  }
  for (const status of [400, 401, 403, 404, 429]) {
    const api = createSolarixClient({ credentials, now: () => timestamp, fetch: async () => signed({ detail: credentials.secret }, { status }) });
    await assert.rejects(api.submit(input, id), error => error.uncertain === false && !error.message.includes(credentials.secret));
  }
});

test("invalid stock does not become zero inventory and credentials are verified before saving", async () => {
  const store = storage();
  const api = createSolarixService({ ...store, now: () => timestamp, fetch: async () => signed({ tiers: [{ duration: "1m", tokens: 2, boosts: 3 }] }) });
  await assert.rejects(api.stock(), /invalid stock/);
  await assert.rejects(api.saveConfig({ slug: "new-slug", secret: "new-secret" }));
  assert.deepEqual(JSON.parse(store.values.get("solarix_aio_config")), credentials);
  const metadata = await api.config();
  assert.deepEqual(metadata, { configured: true, slug: credentials.slug, secretSuffix: "1234" });
  assert.equal(JSON.stringify(metadata).includes(credentials.secret), false);
});

test("an integration may expose one duration without inventing counts for the other", async () => {
  const api = createSolarixClient({ credentials, now: () => timestamp, fetch: async () => signed({ tiers: [stock.tiers[1]] }) });
  assert.deepEqual((await api.stock()).tiers, [{ duration: "3m", label: "3 Months", tokens: 20, boosts: 40 }]);
});

test("concurrent submissions share one atomic receipt and make only one upstream order", async () => {
  const gate = deferred(), store = storage(), calls = [];
  const service = createSolarixService({ ...store, now: () => timestamp, fetch: async (_url, options) => {
    if (options.method === "GET") return signed(stock);
    calls.push(options); await gate.promise; return signed(result);
  } });
  const [first, second] = await Promise.all([service.start({ ...input, requestId: id }), service.start({ ...input, requestId: id })]);
  assert.equal(first.id, second.id); assert.equal(first.status, "running"); assert.equal(calls.length, 1);
  assert.equal((await service.read(id)).status, "running");
  gate.resolve(); await service.executions.get(id);
  const finished = await service.read(id);
  assert.equal(finished.status, "completed"); assert.deepEqual(finished.result, normalizeSolarixResult(result, input));
  await service.start({ ...input, requestId: id }); assert.equal(calls.length, 1);
  await assert.rejects(service.start({ ...input, requestId: id, amount: 12 }), { statusCode: 409 });
  assert.ok([...store.values.keys()].every(key => key.startsWith("solarix_aio_")));
});

test("a lost upstream response is saved as uncertain, and a restart never repeats it", async () => {
  const store = storage(); let calls = 0;
  const service = createSolarixService({ ...store, now: () => timestamp, fetch: async (_url, { method }) => {
    if (method === "GET") return signed(stock);
    calls++; throw Error("socket closed");
  } });
  await service.start({ ...input, requestId: id }); await service.executions.get(id);
  assert.equal((await service.read(id)).status, "uncertain");
  const restarted = createSolarixService({ ...store, now: () => timestamp, fetch: async () => { calls++; return signed(result); } });
  assert.equal((await restarted.start({ ...input, requestId: id })).status, "uncertain");
  assert.equal(calls, 1);
});

test("interrupted running receipts become unconfirmed instead of resubmitting after restart", async () => {
  const store = storage();
  store.values.set(`solarix_aio_delivery_${id}`, JSON.stringify({ id, input, status: "running", startedAt: new Date(timestamp - 241000).toISOString() }));
  const service = createSolarixService({ ...store, now: () => timestamp, fetch: () => { throw Error("Must never call provider"); } });
  assert.equal((await service.read(id)).status, "uncertain");
  assert.equal((await service.start({ ...input, requestId: id })).status, "uncertain");
});

test("stock is briefly cached, configuration removal disables access, receipts stay readable", async () => {
  const store = storage(); let calls = 0, time = timestamp;
  const service = createSolarixService({ ...store, now: () => time, fetch: async () => { calls++; return signed(stock, { at: time }); } });
  await service.stock(); await service.stock(); assert.equal(calls, 1);
  time += 16000; await service.stock(); assert.equal(calls, 2);
  await service.clearConfig();
  assert.equal((await service.config()).configured, false);
  await assert.rejects(service.stock(), { statusCode: 503 });
});

test("Solarix delivery checks authorization before claiming and replays a saved receipt read-only", async () => {
  const db = storage();
  const calls = [];
  const svc = createSolarixService({ ...db, now: () => timestamp, fetch: async (_url, { method }) => {
    calls.push(method);
    return signed(method === "GET" ? stock : result);
  } });
  const request = { ...input, requestId: id };
  assert.equal(await svc.start(request, () => false), null);
  assert.equal(db.values.size, 1);
  assert.deepEqual(calls, []);
  assert.equal((await svc.start(request, () => true)).id, id);
  await svc.executions.get(id);
  assert.equal((await svc.start(request, () => assert.fail("A saved receipt must not run authorization again"))).id, id);
  assert.deepEqual(calls, ["GET", "POST"]);
});

test("Solarix rechecks the selected tier before reserving a receipt or claiming the integration order", async () => {
  const store = storage();
  let checks = 0;
  const service = createSolarixService({ ...store, now: () => timestamp, fetch: async (_url, { method }) => {
    assert.equal(method, "GET");
    return signed(++checks === 1 ? stock : { tiers: [{ duration: "1m", tokens: 2, boosts: 4 }] });
  } });
  assert.equal((await service.stock()).tiers[0].boosts, 120);
  await assert.rejects(service.startIntegration({ ...input, requestId: id }, () => assert.fail("No external claim before stock validation")), { statusCode: 409, code: "solarix_insufficient_stock" });
  assert.equal(checks, 2);
  assert.equal(service.executions.size, 0);
  assert.equal(store.values.size, 1);
});

test("every Solarix route requires the existing authenticated session", () => {
  const routes = [], requireSession = () => {};
  const app = Object.fromEntries(["get", "put", "delete", "post"].map(method => [method, (path, ...handlers) => routes.push({ method, path, handlers })]));
  registerSolarixRoutes(app, { requireSession, service: {} });
  assert.equal(routes.length, 7);
  assert.ok(routes.every(route => route.handlers[0] === requireSession && route.path.startsWith("/api/solarix-aio/")));
});
