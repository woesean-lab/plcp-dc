import assert from "node:assert/strict";
import test from "node:test";
import { createMacBoostsService } from "./macboosts.mjs";

const requestId = "6817f6ca-4ffd-43af-99dd-43322d00603d";
const order = { requestId, invite: "https://discord.gg/sample-invite", amount: 30, boostType: "1m", pricePerBoost: 0.25 };
const allow = async () => true;

function setup({ stock = 83, balance = 100, odd = false, submit, result, accountError = false } = {}) {
  const storage = new Map();
  const requests = [];
  const timestamp = Date.parse("2026-04-01T00:00:00Z");
  const account = { status: "success", blocked: false, allow_odd_quantity: odd, credit_balance: balance,
    available_boost_types: [{ id: "1m", label: "1 Month", stock_boosts: stock, price_per_boost: "0.25", days: 30 }] };
  const complete = { id: "mock-order", boostType: "1m", serverLink: "https://discord.gg/sample-invite", status: "Completed", amount: "30/30", success: 30, failed: 0 };
  const service = createMacBoostsService({
    load: async key => storage.get(key), save: async (key, value) => storage.set(key, value), remove: async key => storage.delete(key),
    claim: async (key, value) => {
      if (storage.has(key)) return false;
      storage.set(key, value);
      return true;
    },
    now: () => timestamp,
    extractInvite: value => typeof value === "string" ? value.replace(/^https:\/\/discord\.gg\//, "") : null,
    fetch: async (url, options) => {
      requests.push({ url, ...options });
      assert.equal(url.origin, "https://autodeliver.app");
      assert.equal(options.redirect, "error");
      if (url.pathname.startsWith("/api/status/")) return Response.json({ status: "success", order: { ...complete, ...result } });
      assert.equal(url.pathname, "/api/reseller");
      assert.equal(url.searchParams.get("key"), "RSL-example");
      if (options.method === "POST") return submit ? submit() : Response.json({ status: "success", order_id: complete.id });
      if (accountError && requests.length > 1) return Response.json({ status: "error" }, { status: 503 });
      return Response.json({ ...account, reseller_key: "RSL-example" });
    }
  });
  return { service, requests, storage };
}

test("MacBoosts checks stock and returns packages without exposing the reseller key", async () => {
  const { service, requests } = setup({ stock: "83.0" });
  assert.deepEqual(await service.stock(), { configured: false, products: [] });
  assert.equal(requests.length, 0);
  assert.deepEqual(await service.saveConfig({ apiKey: "RSL-example" }), { configured: true });
  assert.deepEqual(await service.stock(), { configured: true, blocked: false, allowOddQuantity: false, balanceUsd: 100,
    checkedAt: "2026-04-01T00:00:00.000Z", products: [{ id: "1m", label: "1 Month", stockBoosts: 83, pricePerBoost: 0.25 }] });
  assert.deepEqual(requests.map(call => call.method), ["GET", "GET"]);
});

test("MacBoosts rejects over 30 before any stock check or authorization", async () => {
  const { service, requests, storage } = setup();
  await assert.rejects(service.start({ ...order, amount: 31 }, async () => assert.fail("Authorization should not be reached")), { statusCode: 400 });
  assert.equal(storage.size, 0);
  assert.equal(requests.length, 0);
});

test("MacBoosts checks current customer approval, stock, parity, price and balance before submitting", async () => {
  for (const scenario of [
    { settings: {}, input: { amount: 29 } }, { settings: { stock: 29 }, input: {} },
    { settings: {}, input: { pricePerBoost: 0.20 } }, { settings: { balance: 7.49 }, input: {} }
  ]) {
    const { service, requests, storage } = setup(scenario.settings);
    await service.saveConfig({ apiKey: "RSL-example" });
    assert.equal(await service.start(order, async () => false), null);
    assert.equal(requests.length, 1);
    await assert.rejects(service.start({ ...order, ...scenario.input }, allow), { statusCode: 409 });
    assert.equal(storage.size, 1);
    assert.ok(requests.every(call => call.method === "GET"));
  }
  const { service } = setup({ accountError: true });
  await service.saveConfig({ apiKey: "RSL-example" });
  await assert.rejects(service.start(order, allow), { statusCode: 502, code: "macboosts_stock_unavailable" });
});

test("MacBoosts submits 30 boosts once and reads the confirmed order without the reseller key", async () => {
  const { service, requests } = setup();
  await service.saveConfig({ apiKey: "RSL-example" });
  await Promise.all([service.start(order, allow), service.start(order, allow)]);
  await service.executions.get(requestId);
  const receipt = await service.read(requestId);
  assert.equal(receipt.status, "completed");
  assert.equal(receipt.added, 30);
  const submits = requests.filter(call => call.method === "POST");
  assert.equal(submits.length, 1);
  assert.deepEqual(JSON.parse(submits[0].body), { boost_type: "1m", boost_amount: 30, server_link: "sample-invite" });
  const statusReads = requests.filter(call => call.url.pathname === "/api/status/mock-order");
  assert.ok(statusReads.length > 0);
  assert.ok(statusReads.every(call => call.method === "GET" && !call.url.search));
});

test("MacBoosts does not repeat an uncertain purchase and requires matching delivery details", async () => {
  for (const settings of [{ submit: () => { throw new Error("Mock timeout"); } }, { result: { serverLink: "https://discord.gg/another-invite" } }]) {
    const { service, requests } = setup(settings);
    await service.saveConfig({ apiKey: "RSL-example" });
    await service.start(order, allow);
    await service.executions.get(requestId);
    assert.equal((await service.read(requestId)).status, "uncertain");
    assert.equal((await service.start(order, allow)).status, "uncertain");
    assert.equal(requests.filter(call => call.method === "POST").length, 1);
  }
});
