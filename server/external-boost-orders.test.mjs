import assert from "node:assert/strict";
import test from "node:test";
import { createExternalBoostOrders } from "./external-boost-orders.mjs";
import { createMacBoostsService, MACBOOSTS_RECEIPT_PREFIX } from "./macboosts.mjs";
import { createSolarixService, SOLARIX_RECEIPT_PREFIX } from "./solarix-aio.mjs";

test("Orders lists saved receipts from both sources and public Monitor resolves only matching integration orders", async () => {
  const solarixId = "50ab9410-9820-432a-9026-1f990d090184";
  const panelId = "50ab9410-9820-432a-9026-1f990d090185";
  const pilotId = "50ab9410-9820-432a-9026-1f990d090186";
  const missingReceiptId = "50ab9410-9820-432a-9026-1f990d090187";
  const wrongAmountId = "50ab9410-9820-432a-9026-1f990d090188";
  const startedAt = "2026-12-28T12:00:00.000Z";
  const stored = new Map();
  const pilot = new Map([
    [solarixId, { external_id: "pilot-solarix", amount: 8, state: "solarix" }],
    [pilotId, { external_id: "pilot-mboosts", amount: 8, state: "macboosts" }],
    [missingReceiptId, { external_id: "pilot-missing", amount: 8, state: "macboosts" }],
    [wrongAmountId, { external_id: "pilot-mismatch", amount: 10, state: "solarix-aio" }]
  ]);
  const storage = {
    load: async key => stored.get(key),
    save: async (key, value) => stored.set(key, value)
  };
  for (const id of [solarixId, wrongAmountId]) {
    await storage.save(SOLARIX_RECEIPT_PREFIX + id, JSON.stringify({
      id, startedAt, status: "completed", input: { invite: "invite-fixture", amount: 8, duration: "1m" },
      result: { countUnit: "boosts", boosted: 5, guildName: "Test server", orderId: "internal-order" }
    }));
  }
  for (const id of [panelId, pilotId]) {
    await storage.save(MACBOOSTS_RECEIPT_PREFIX + id, JSON.stringify({
      id, startedAt, acceptedAt: startedAt, status: "running", added: 0, orderId: "internal-order",
      input: { invite: "invite-fixture", amount: 8, boostType: "2weeks", pricePerBoost: 0.50 }
    }));
  }
  await storage.save("macboosts_api_key", "unused-key");
  const pool = {
    async query(sql, params) {
      if (sql.includes("WITH receipts")) {
        return { rows: Array.from(stored).flatMap(([setting_key, encrypted_value]) => {
          const prefix = params.find(value => setting_key.startsWith(value));
          if (!prefix) return [];
          const uniqid = setting_key.slice(prefix.length);
          return [{ uniqid, setting_key, encrypted_value, ...pilot.get(uniqid) }];
        }) };
      }
      assert.match(sql, /uniqid = \$1 AND kind = 'boosts'/);
      const record = pilot.get(params[0]);
      return { rows: record ? [record] : [] };
    }
  };
  const solarix = createSolarixService({ ...storage, fetch: () => assert.fail("Solarix reads its stored receipt") });
  let statusReads = 0;
  const macBoosts = createMacBoostsService({
    ...storage, extractInvite: value => value,
    fetch: async (url, request) => {
      statusReads++;
      assert.equal(url.pathname, "/api/status/internal-order");
      assert.equal(url.search, "");
      assert.equal(request.method, "GET");
      return Response.json({ status: "success", order: { id: "internal-order", serverLink: "invite-fixture",
        boostType: "2weeks", status: "completed", amount: "8/8", success: 8, failed: 0 } });
    }
  });
  const orders = createExternalBoostOrders({ pool, decrypt: value => value, solarix, macBoosts, normalizeGuildName: value => value });

  const listed = await orders.list();
  assert.equal(listed.length, 4);
  assert.equal(listed.find(row => row.uniqid === solarixId).externalBoost.externalId, "pilot-solarix");
  assert.equal(listed.find(row => row.uniqid === panelId).externalBoost.externalId, undefined);
  assert.equal(listed.find(row => row.uniqid === pilotId).status, "PROCESS");
  assert.doesNotMatch(JSON.stringify(listed), /pricePerBoost|internal-order|unused-key/);
  assert.equal(statusReads, 0);
  for (const id of [missingReceiptId, wrongAmountId, panelId]) assert.equal(await orders.readPublic(id), null);
  assert.equal(statusReads, 0);
  assert.deepEqual(await orders.readPublic(solarixId), {
    uniqid: solarixId, createdAt: startedAt, amount: 8, added: 5, status: "PARTIAL",
    externalBoost: { packageLabel: "1 Month" }, isEldoradoSale: true
  });
  assert.deepEqual(await orders.readPublic(pilotId), {
    uniqid: pilotId, createdAt: startedAt, amount: 8, added: 8, status: "COMPLETED",
    externalBoost: { packageLabel: "2 Weeks" }, isEldoradoSale: true
  });
  assert.equal((await orders.list()).find(row => row.uniqid === pilotId).status, "COMPLETED");
  await orders.readPublic(pilotId);
  assert.equal(statusReads, 1);
});
