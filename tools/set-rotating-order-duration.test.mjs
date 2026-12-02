import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { planDurationChange, changeOrderDuration, credentialCodec } from "./set-rotating-order-duration.mjs";

const day = 86400_000;
const now = Date.parse("2026-12-02T12:00:00Z");
const order = { uniqid: "dcord_test", status: "COMPLETED", boostStockPool: "rotating", rotatingDurationDays: 30, amount: 4, dcordResults: [{ boosted: true, status: "joined + boosted" }] };
const row = { id: "first", token: "private-account-line", orderId: order.uniqid, orderIndex: 0, status: "in_use", startedAt: new Date(now - 9 * day).toISOString(), customerEndsAt: new Date(now + 21 * day).toISOString(), subscriptionStartedAt: new Date(now - 9 * day).toISOString(), expiresAt: new Date(now + 81 * day).toISOString(), rotatingDurationDays: 30, history: [] };

test("seven-day test ends only the selected order's customer period and preserves Nitro and other orders", () => {
  const other = { ...row, id: "other", orderId: "another-order" };
  const before = structuredClone([row, other]);
  const plan = planDurationChange(order, [row, other], 7, now);
  assert.equal(plan.expiredDeliveries, 1);
  assert.equal(plan.rows[0].status, "available");
  assert.equal(plan.rows[0].orderId, null);
  assert.equal(plan.rows[0].expiresAt, row.expiresAt);
  assert.equal(plan.rows[0].subscriptionStartedAt, row.subscriptionStartedAt);
  assert.equal(plan.rows[0].history[0].rotatingDurationDays, 7);
  assert.equal(plan.rows[0].history[0].customerEndsAt, new Date(now - 2 * day).toISOString());
  assert.deepEqual(plan.rows[1], other);
  assert.deepEqual([row, other], before, "preview does not mutate its inputs");
  assert.ok(!JSON.stringify(plan.changes).includes(row.token));
});

test("recent deliveries retain their remaining seven-day period and subscription expiry is never recomputed", () => {
  const legacy = { ...row, startedAt: new Date(now - day).toISOString() };
  delete legacy.subscriptionStartedAt;
  const plan = planDurationChange(order, [legacy], 7, now);
  assert.equal(plan.expiredDeliveries, 0);
  assert.equal(plan.rows[0].status, "in_use");
  assert.equal(plan.rows[0].customerEndsAt, new Date(now + 6 * day).toISOString());
  assert.equal(plan.rows[0].expiresAt, legacy.expiresAt);
  assert.equal(plan.rows[0].subscriptionStartedAt, undefined);
});

test("one-off maintenance accepts delivered assignments regardless of the order's overall status", () => {
  for (const status of ["COMPLETED", "PARTIAL", "PROCESS", "PAUSED", "WAITING", "ERROR"]) {
    assert.equal(planDurationChange({ ...order, status }, [row], 7, now).expiredDeliveries, 1);
  }
});

test("maintenance rejects regular, unconfirmed, unstarted and already-reassigned deliveries", () => {
  assert.throws(() => planDurationChange({ ...order, boostStockPool: "regular" }, [row], 7, now), /Rotating order/);
  assert.throws(() => planDurationChange({ ...order, dcordResults: [{ taskPending: true }] }, [row], 7, now), /unconfirmed/);
  assert.throws(() => planDurationChange(order, [{ ...row, status: "reserved" }], 7, now), /In use/);
  assert.throws(() => planDurationChange(order, [{ ...row, orderId: "new-order" }], 7, now), /no current/);
  assert.throws(() => planDurationChange(order, [row], 6, now), /7 to 87/);
});

const runtime = new URL("../output/category-transfer-test/node_modules/@electric-sql/pglite/dist/index.js", import.meta.url);
test("database preview is read only, apply is atomic and a failed write rolls back both records", { skip: !fs.existsSync(runtime) }, async () => {
  const { PGlite } = await import(runtime.href);
  const db = new PGlite();
  const codec = credentialCodec("test-only-password");
  let failWrite = false, released = 0;
  const query = async (sql, values) => {
    if (sql.includes("pg_advisory_xact_lock") || sql.startsWith("SET LOCAL")) return { rows: [] };
    if (failWrite && sql.startsWith("UPDATE app_settings")) throw new Error("simulated failure");
    return db.query(sql, values);
  };
  const pool = { connect: async () => ({ query, release() { released++; } }) };
  try {
    await db.exec("CREATE TABLE tracked_orders (uniqid TEXT PRIMARY KEY, payload JSONB, updated_at TIMESTAMPTZ); CREATE TABLE app_settings (setting_key TEXT PRIMARY KEY, encrypted_value TEXT, updated_at TIMESTAMPTZ)");
    const encrypted = codec.encrypt(JSON.stringify([row]));
    await db.query("INSERT INTO tracked_orders VALUES ($1,$2,NOW())", [order.uniqid, JSON.stringify(order)]);
    await db.query("INSERT INTO app_settings VALUES ('dcord_rotating_boost_stock',$1,NOW())", [encrypted]);
    const run = apply => changeOrderDuration({ pool, ...codec, orderId: order.uniqid, days: 7, now, apply });
    const saved = async () => ({ order: (await db.query("SELECT payload FROM tracked_orders")).rows[0].payload, encrypted: (await db.query("SELECT encrypted_value FROM app_settings")).rows[0].encrypted_value });
    assert.equal((await run(false)).expiredDeliveries, 1);
    assert.deepEqual(await saved(), { order, encrypted });
    failWrite = true;
    await assert.rejects(run(true), /simulated failure/);
    assert.deepEqual(await saved(), { order, encrypted });
    failWrite = false;
    assert.equal((await run(true)).applied, true);
    const result = await saved();
    assert.deepEqual(result.order, { ...order, rotatingDurationDays: 7 });
    assert.equal(JSON.parse(codec.decrypt(result.encrypted))[0].status, "available");
    assert.ok(!result.encrypted.includes(row.token));
    assert.equal(released, 3);
  } finally { await db.close(); }
});
