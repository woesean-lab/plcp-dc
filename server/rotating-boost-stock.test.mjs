import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createRotatingBoostStock, legacyTokenCheckId, refreshRotatingRows, syncRotatingOrder, tokenIdentity, BOOST_PERIOD_MS, BOOST_SUBSCRIPTION_MS } from "./rotating-boost-stock.mjs";

import { createRotatingTokenChecker, createStockTokenChecker } from "./rotating-token-check.mjs";
import { isRotatingAccountAvailable } from "../shared/rotating-duration.mjs";

const day = 86400_000;
const later = (days) => new Date(Date.now() + days * day).toISOString();

// Transactional in-memory SQL adapter: exercises inventory operations without a live database.
function fixture() {
  const settings = new Map();
  const orders = new Map();
  const assignments = new Map();
  let queue = Promise.resolve();
  let failInventoryWrite = false;
  function readSetting(key) {
    const value = settings.get(key);
    return { rows: value ? [{ encrypted_value: value }] : [] };
  }
  const pool = {
    async query(sql, [key]) {
      assert.match(sql, /^SELECT encrypted_value/);
      return readSetting(key);
    },
    async connect() {
      let unlock;
      let writes = new Map();
      return {
        async query(sql, args = []) {
          if (sql === "BEGIN") return { rows: [] };
          if (sql.includes("pg_advisory_xact_lock")) {
            const previous = queue;
            queue = new Promise((resolve) => { unlock = resolve; });
            await previous;
            return { rows: [] };
          }
          if (sql === "COMMIT" || sql === "ROLLBACK") {
            if (sql === "COMMIT") writes.forEach((value, key) => settings.set(key, value));
            writes = new Map(); unlock?.();
            return { rows: [] };
          }
          if (sql.startsWith("SELECT encrypted_value")) {
            return readSetting(args[0]);
          }
          if (sql.includes("INSERT INTO app_settings")) {
            if (args[0] === "dcord_rotating_boost_stock" && failInventoryWrite) {
              failInventoryWrite = false;
              throw new Error("Inventory write failed");
            }
            writes.set(args[0], args[1]);
            return { rows: [] };
          }
          if (sql.includes("FROM tracked_orders")) {
            const ids = Array.isArray(args[0]) ? args[0] : [args[0]];
            return { rows: ids.filter((id) => orders.has(id)).map((id) => ({ payload: orders.get(id) })) };
          }
          throw new Error(`Unexpected SQL: ${sql}`);
        },
        release() {}
      };
    }
  };
  const reopen = () => createRotatingBoostStock({ pool, encrypt: (text) => Buffer.from(text).toString("base64"), decrypt: (text) => Buffer.from(text, "base64").toString(), loadOrderAssignment: async (orderId) => assignments.get(orderId) });
  const stock = reopen();
  const read = () => JSON.parse(Buffer.from(settings.get("dcord_rotating_boost_stock"), "base64").toString());
  const write = (rows) => settings.set("dcord_rotating_boost_stock", Buffer.from(JSON.stringify(rows)).toString("base64"));
  const seed = async (tokens, expiresAt) => {
    const rows = settings.has("dcord_rotating_boost_stock") ? read() : [];
    for (const token of tokens) rows.push({ id: crypto.randomUUID(), fingerprint: crypto.createHash("sha256").update(tokenIdentity(token)).digest("hex"), token, subscriptionStartedAt: new Date(Date.parse(expiresAt) - BOOST_SUBSCRIPTION_MS).toISOString(), expiresAt, status: "available", history: [], createdAt: new Date(Date.now()).toISOString() });
    write(rows);
    return stock.list();
  };
  const seedRegular = (value) => settings.set("dcord_boost_token_stock", Buffer.from(JSON.stringify(value)).toString("base64"));
  const readRegular = () => JSON.parse(Buffer.from(settings.get("dcord_boost_token_stock"), "base64").toString());
  return { stock, seed, seedRegular, readRegular, orders, assignments, reopen, read, write, settings, failNextInventoryWrite: () => { failInventoryWrite = true; } };
}

test("regular checks batch one duration, survive reopen and shuffle, and keep the other duration independent", async () => {
  const f = fixture();
  f.seedRegular({ oneMonth: ["recovered| alpha", "beta"], threeMonth: ["alpha"] });
  const submissions = [];
  const client = {
    createTokenCheck: async token => { submissions.push([token]); return "three-month"; },
    createTokenChecks: async tokens => { submissions.push(tokens); return "one-month"; },
    getTokenCheck: async job => { assert.equal(job, "three-month"); return { status: "invalid" }; },
    getTokenChecks: async (job, tokens) => {
      assert.equal(job, "one-month");
      return tokens.map(token => ({ status: token === "alpha" ? "valid" : "locked" }));
    }
  };
  const checkerFor = stock => createStockTokenChecker({ stock: { withAccounts: stock.withLegacyStockCheckRows }, client });
  const oneMonth = ["alpha", "beta"].map(token => legacyTokenCheckId(1, token));
  const threeMonth = [legacyTokenCheckId(3, "alpha")];
  const checker = checkerFor(f.stock);
  assert.equal((await checker.startMany(oneMonth)).submitted, 2);
  assert.equal((await checker.startMany(oneMonth)).skipped, 2);
  await assert.rejects(checker.startMany([legacyTokenCheckId(3, "beta")]), { statusCode: 404 });
  assert.equal((await checker.startMany(threeMonth)).submitted, 1);
  assert.deepEqual(submissions, [["alpha", "beta"], ["alpha"]]);

  await f.stock.shuffleLegacyStock(1, ["alpha", "beta"]);
  const reopened = f.reopen();
  await checkerFor(reopened).refresh();
  assert.deepEqual((await reopened.listLegacyStockChecks()).map(({ duration, token, check }) => {
    assert.ok(check.checkedAt);
    assert.equal(check.jobId, undefined);
    assert.equal(check.requestId, undefined);
    return [duration, token, check.status];
  }), [[1, "beta", "locked"], [1, "alpha", "valid"], [3, "alpha", "invalid"]]);
  assert.deepEqual(f.readRegular().oneMonth, ["beta", "recovered| alpha"]);
  assert.deepEqual(f.readRegular().threeMonth, ["alpha"]);
});

test("regular checks ignore late results when the account leaves stock and is later re-added", async () => {
  const f = fixture();
  f.seedRegular({ oneMonth: [], threeMonth: ["alpha"] });
  const client = {
    createTokenCheck: async () => "job",
    getTokenCheck: async () => {
      await f.stock.saveLegacyStock({ oneMonth: [], threeMonth: [] });
      await f.stock.saveLegacyStock({ oneMonth: [], threeMonth: ["alpha"] });
      return { status: "valid" };
    }
  };
  const checker = createStockTokenChecker({ stock: { withAccounts: f.stock.withLegacyStockCheckRows }, client });
  await checker.startMany([legacyTokenCheckId(3, "alpha")]);
  await checker.refresh();
  assert.deepEqual(await f.stock.listLegacyStockChecks(), []);
  assert.deepEqual(f.readRegular(), { oneMonth: [], threeMonth: ["alpha"] });
});

test("stock checks submit valid tokens from a mixed selection and leave rejected stock rows intact", async () => {
  const f = fixture();
  const accountToken = `${"A".repeat(24)}.${"B".repeat(6)}.${"C".repeat(26)}`;
  const validLine = `member@example.test:synthetic-password:${accountToken}:synthetic-2fa`;
  const malformedLine = `other@example.test:synthetic-password:missing-token:${accountToken}`;
  const tokens = [malformedLine, validLine, "bare-token"];
  f.seedRegular({ oneMonth: [], threeMonth: tokens });
  const submissions = [];
  const client = {
    createTokenChecks: async values => { submissions.push(values); return "job"; },
    getTokenChecks: async () => [{ status: "valid" }, { status: "locked" }]
  };
  const checker = createStockTokenChecker({ stock: { withAccounts: f.stock.withLegacyStockCheckRows }, client });
  const ids = tokens.map(line => legacyTokenCheckId(3, line));
  await assert.rejects(checker.start(ids[0]), { statusCode: 400 });
  assert.equal(submissions.length, 0);

  assert.deepEqual(await checker.startMany(ids), { queued: true, submitted: 2, skipped: 0 });
  assert.deepEqual(submissions, [[accountToken, "bare-token"]]);
  await checker.refresh();
  const checks = await f.stock.listLegacyStockChecks();
  assert.deepEqual(checks.map(({ check }) => check.status), ["error", "valid", "locked"]);
  assert.match(checks[0].check.message, /single Discord token/);
  assert.deepEqual(checks.map(({ check }) => check.submittedTokenPreview), [undefined, "…CCCC", "••••"]);
  const { oneMonth, threeMonth } = f.readRegular();
  assert.deepEqual({ oneMonth, threeMonth }, { oneMonth: [], threeMonth: tokens });
});

test("regular stock shuffle persists across reopen and leaves Rotating accounts untouched", async () => {
  const f = fixture();
  await f.seed(["rotating-token"], later(90));
  const rotating = f.read();
  f.seedRegular({ oneMonth: ["a", "keep", "b"], threeMonth: ["c", "d"] });
  const result = await f.stock.shuffleLegacyStock(1, ["a", "b"]);
  assert.equal(result.shuffled, 2);
  assert.deepEqual(f.readRegular(), { oneMonth: ["b", "keep", "a"], threeMonth: ["c", "d"] });
  assert.deepEqual(f.read(), rotating);
  await f.reopen().shuffleLegacyStock(1, ["a", "b"]);
  assert.deepEqual(f.readRegular().oneMonth, ["a", "keep", "b"]);
});

test("concurrent pool shuffles merge under the shared stock transaction lock", async () => {
  const f = fixture();
  f.seedRegular({ oneMonth: ["a", "b"], threeMonth: ["c", "d"] });
  await Promise.all([f.stock.shuffleLegacyStock(1, ["a", "b"]), f.stock.shuffleLegacyStock(3, ["c", "d"])]);
  assert.deepEqual(f.readRegular(), { oneMonth: ["b", "a"], threeMonth: ["d", "c"] });
});

test("stale shuffle requests cannot resurrect consumed stock and write failures roll back reordering", async () => {
  const f = fixture();
  f.seedRegular({ oneMonth: ["b", "c"], threeMonth: [] });
  await assert.rejects(f.stock.shuffleLegacyStock(1, ["a", "b"]), { statusCode: 409 });
  assert.deepEqual(f.readRegular(), { oneMonth: ["b", "c"], threeMonth: [] });
  f.failNextInventoryWrite();
  await assert.rejects(f.stock.shuffleLegacyStock(1, ["b", "c"]), /Inventory write failed/);
  assert.deepEqual(f.readRegular(), { oneMonth: ["b", "c"], threeMonth: [] });
  await f.stock.shuffleLegacyStock(1, ["b", "c"]);
  assert.deepEqual(f.readRegular().oneMonth, ["c", "b"]);
});

test("removal leaves other stock and legacy proxy settings untouched", async () => {
  const f = fixture();
  const [first, second] = await f.seed(["one", "two"], later(90));
  const rows = f.read(); rows[0].proxy = "http://assigned:8080"; f.write(rows);
  let callbackToken;
  await f.stock.remove(first.id, async (row) => { callbackToken = row.token; });
  assert.equal(callbackToken, "one");
  assert.deepEqual((await f.stock.list()).map((row) => row.id), [second.id]);
  assert.equal(f.settings.has("dcord_rotating_boost_proxies"), false);
});

test("accounts can be removed in every status without changing order history", async () => {
  for (const status of ["available", "reserved", "in_use", "review", "expired"]) {
    const f = fixture();
    const [first, second] = await f.seed(["one", "two"], later(90));
    const order = { uniqid: "active-order", status: "COMPLETED", added: 2, dcordResults: [{ boosted: true, status: "success" }] };
    f.orders.set(order.uniqid, structuredClone(order));
    const rows = f.read();
    Object.assign(rows[0], { status, orderId: order.uniqid, orderIndex: 0, customerEndsAt: later(20), tokenCheck: { status: "running", jobId: "check-job" } });
    f.write(rows);
    await f.stock.remove(first.id);
    assert.deepEqual((await f.stock.list()).map(row => row.id), [second.id]);
    assert.deepEqual(f.orders.get(order.uniqid), order);
    assert.equal(await f.stock.canSubmit(order.uniqid, "one"), false);
    await f.stock.sync(order);
    assert.deepEqual((await f.stock.list()).map(row => row.id), [second.id]);
    assert.deepEqual(await f.stock.reserveForDelivery(1, { uniqid: "new-order" }), { tokens: ["two"], proxies: [] });
  }
});

test("failed cleanup rolls back removal even for an in-use account", async () => {
  const f = fixture(); const [row] = await f.seed(["one"], later(90));
  const rows = f.read(); Object.assign(rows[0], { status: "in_use", customerEndsAt: later(20) }); f.write(rows);
  await assert.rejects(f.stock.remove(row.id, async () => { throw new Error("cleanup failed"); }), /cleanup failed/);
  assert.equal(f.read()[0].id, row.id); assert.equal(f.read()[0].status, "in_use");
});

test("moving deduplicates account identities, starts the clock and removes source tokens", async t => {
  const now = Date.now(); t.mock.method(Date, "now", () => now);
  const { stock, seedRegular, readRegular, settings } = fixture();
  seedRegular({ oneMonth: ["one-month"], threeMonth: ["account-token", "mail:pass:account-token:2fa", "keep-token"] });
  const { accounts: rows, stock: summary } = await stock.moveFromStock(1);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "available");
  assert.equal("token" in rows[0], false);
  assert.equal(JSON.stringify(rows).includes("mail:pass"), false);
  assert.equal(settings.get("dcord_rotating_boost_stock").includes("account-token"), false);
  assert.equal(Date.parse(rows[0].expiresAt), now + BOOST_SUBSCRIPTION_MS);
  assert.equal(Date.parse(rows[0].subscriptionStartedAt), now);
  assert.equal(rows[0].subscriptionStartedAt, rows[0].createdAt);
  assert.deepEqual(summary, { oneMonth: 1, threeMonth: 1 });
  assert.deepEqual(readRegular(), { oneMonth: ["one-month"], threeMonth: ["keep-token"] });
});

test("stock waiting time counts toward 90 days and assignment/reuse preserve the transfer clock", async (t) => {
  let clock = Date.now();
  t.mock.method(Date, "now", () => clock);
  const { stock, seedRegular } = fixture();
  seedRegular({ oneMonth: [], threeMonth: ["token"] });
  await stock.moveFromStock(1);
  const transferredAt = clock;
  clock += 10 * day;
  const [waiting] = await stock.list();
  assert.equal(waiting.status, "available");
  assert.equal(Date.parse(waiting.expiresAt), transferredAt + BOOST_SUBSCRIPTION_MS);
  await stock.reserve(1, { uniqid: "first" });
  const [assigned] = await stock.list();
  assert.equal(Date.parse(assigned.subscriptionStartedAt), transferredAt);
  assert.equal(Date.parse(assigned.expiresAt), transferredAt + BOOST_SUBSCRIPTION_MS);
  await stock.sync({ uniqid: "first", dcordResults: [{ boosted: true, status: "success" }] });
  clock += BOOST_PERIOD_MS;
  await stock.reserve(1, { uniqid: "second" });
  const [reused] = await stock.list();
  assert.equal(reused.expiresAt, assigned.expiresAt);
  assert.equal(reused.subscriptionStartedAt, assigned.subscriptionStartedAt);
});

test("1 month transfers start 30 days, preserve credentials and leave 3 month stock untouched", async t => {
  const now = Date.now(); t.mock.method(Date, "now", () => now);
  const f = fixture();
  f.seedRegular({ oneMonth: ["mail:pass:one:2fa", "one", "two"], threeMonth: ["three"] });
  const result = await f.stock.moveFromStock(2, 1);
  assert.deepEqual(result.stock, { oneMonth: 0, threeMonth: 1 });
  assert.ok(result.accounts.every(row => row.subscriptionMonths === 1 && Date.parse(row.expiresAt) === now + 30 * day && Date.parse(row.subscriptionStartedAt) === now));
  assert.deepEqual(f.readRegular(), { oneMonth: [], threeMonth: ["three"] });
  assert.ok(f.read().some(row => row.token === "mail:pass:one:2fa"));
  assert.ok((await f.reopen().list()).every(row => row.subscriptionMonths === 1));
});

test("both transfer sources exclude identities present in the other pool or already in Rotating", async () => {
  for (const duration of [1, 3]) {
    const f = fixture(); await f.seed(["existing"], later(90));
    const source = duration === 1 ? "oneMonth" : "threeMonth", other = duration === 1 ? "threeMonth" : "oneMonth";
    f.seedRegular({ [source]: ["existing", "shared", "fresh"], [other]: ["shared"] });
    const result = await f.stock.moveFromStock(1, duration);
    const moved = result.accounts.find(row => row.subscriptionMonths === duration);
    assert.equal(Date.parse(moved.expiresAt) - Date.parse(moved.createdAt), (duration === 1 ? 30 : 90) * day);
    assert.deepEqual(f.readRegular()[source], ["existing", "shared"]);
    assert.deepEqual(f.readRegular()[other], ["shared"]);
    await assert.rejects(f.stock.moveFromStock(1, duration), /Only 0/);
  }
});

test("1 month clocks include stock waiting time, survive retry/reuse and retire with insufficient time", async t => {
  let clock = Date.now(); t.mock.method(Date, "now", () => clock);
  const f = fixture(); f.seedRegular({ oneMonth: ["one"], threeMonth: [] });
  await f.stock.moveFromStock(1, 1);
  const expiresAt = new Date(clock + 30 * day).toISOString();
  clock += 2 * day;
  assert.equal((await f.stock.list())[0].expiresAt, expiresAt);
  await f.stock.reserve(1, { uniqid: "first", rotatingDurationDays: 7 });
  const [first] = await f.stock.list();
  assert.equal(first.expiresAt, expiresAt);
  await f.stock.sync({ uniqid: "first", dcordResults: [{ status: "failed", boostCount: 0 }] });
  await f.stock.retryFailed({ uniqid: "first" }, "one", 0);
  assert.equal((await f.stock.list())[0].expiresAt, expiresAt);
  await f.stock.sync({ uniqid: "first", dcordResults: [{ boosted: true, status: "success" }] });
  clock += 7 * day;
  await f.stock.reserve(1, { uniqid: "second", rotatingDurationDays: 14 });
  const [reused] = await f.stock.list();
  assert.equal(reused.expiresAt, expiresAt);
  assert.equal(reused.subscriptionStartedAt, first.subscriptionStartedAt);
  assert.equal(reused.history[0].rotatingDurationDays, 7);
  await f.stock.sync({ uniqid: "second", dcordResults: [{ boosted: true, status: "success" }] });
  clock += 14 * day;
  assert.equal((await f.stock.list())[0].status, "expired");
  await assert.rejects(f.stock.reserve(1, { uniqid: "third", rotatingDurationDays: 7 }), /Only 0/);
});

test("mixed pool capacity and reservations respect a 1 month account's 27 day maximum", async t => {
  const now = Date.now(); t.mock.method(Date, "now", () => now);
  const f = fixture(); f.seedRegular({ oneMonth: ["one"], threeMonth: ["three"] });
  await f.stock.moveFromStock(1, 3); await f.stock.moveFromStock(1, 1);
  const rows = await f.stock.list();
  for (const days of [7, 14, 27]) assert.equal(rows.filter(row => isRotatingAccountAvailable(row, days)).length, 2);
  for (const days of [28, 30, 87]) assert.equal(rows.filter(row => isRotatingAccountAvailable(row, days)).length, 1);
  assert.deepEqual(await f.stock.reserve(1, { uniqid: "long", rotatingDurationDays: 30 }), ["three"]);
  await assert.rejects(f.stock.reserve(1, { uniqid: "too-long", rotatingDurationDays: 28 }), /Only 0/);
  assert.deepEqual(await f.stock.reserve(1, { uniqid: "short", rotatingDurationDays: 14 }), ["one"]);
});

test("short deliveries prefer shorter unused subscriptions without changing older expiry priority", async () => {
  const f = fixture(); f.seedRegular({ oneMonth: ["one"], threeMonth: ["three"] });
  await f.stock.moveFromStock(1, 3); await f.stock.moveFromStock(1, 1);
  assert.deepEqual(await f.stock.reserve(1, { uniqid: "short", rotatingDurationDays: 7 }), ["one"]);
});

test("1 month transfers roll back atomically and reject unsupported source durations", async () => {
  const f = fixture(); const original = { oneMonth: ["one"], threeMonth: ["three"] }; f.seedRegular(original);
  for (const duration of [0, 2, 4, "1", null, NaN]) await assert.rejects(f.stock.moveFromStock(1, duration), { statusCode: 400 });
  f.failNextInventoryWrite();
  await assert.rejects(f.stock.moveFromStock(1, 1), /Inventory write failed/);
  assert.deepEqual(f.readRegular(), original); assert.deepEqual(await f.stock.list(), []);
  const results = await Promise.allSettled([f.stock.moveFromStock(1, 1), f.stock.moveFromStock(1, 1)]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  assert.equal((await f.stock.list()).length, 1);
  assert.deepEqual(f.readRegular(), { oneMonth: [], threeMonth: ["three"] });
});

test("clock migration uses the row's subscription and keeps legacy rows at 90 days", () => {
  const now = Date.now(), reservedAt = new Date(now - day).toISOString();
  const rows = refreshRotatingRows([
    { status: "reserved", subscriptionMonths: 1, orderId: "one", reservedAt, history: [] },
    { status: "reserved", orderId: "legacy", reservedAt, history: [] }
  ], now);
  assert.equal(Date.parse(rows[0].expiresAt), Date.parse(reservedAt) + 30 * day);
  assert.equal(Date.parse(rows[1].expiresAt), Date.parse(reservedAt) + 90 * day);
});

test("the transfer API accepts 1/3 month sources, defaults old clients to 3 and rejects other values", async () => {
  const ast = ts.createSourceFile("index.mjs", fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const route = ast.statements.find(node => ts.isExpressionStatement(node) && ts.isCallExpression(node.expression)
    && node.expression.expression.getText(ast) === "app.post" && node.expression.arguments[0]?.text === "/api/dcord/rotating-stock/move");
  for (const duration of [1, 3, undefined, "1", null, 2]) {
    const f = fixture(); const original = { oneMonth: ["one"], threeMonth: ["three"] }; f.seedRegular(original);
    let handler, result, error;
    vm.runInNewContext(route.getText(ast), { app: { post(_path, _auth, callback) { handler = callback; } }, requireSession() {}, rotatingBoostStock: f.stock });
    await handler({ body: { count: 1, ...(duration === undefined ? {} : { duration }) } }, { json(value) { result = value; } }, value => { error = value; });
    if ([1, 3, undefined].includes(duration)) {
      assert.equal(error, undefined); assert.equal(result.accounts[0].subscriptionMonths, duration ?? 3);
      assert.deepEqual(result.stock, duration === 1 ? { oneMonth: 0, threeMonth: 1 } : { oneMonth: 1, threeMonth: 0 });
    } else {
      assert.equal(error.statusCode, 400); assert.deepEqual(f.readRegular(), original); assert.deepEqual(await f.stock.list(), []);
    }
  }
});

test("migration backdates unused and assigned subscriptions to transfer without extending expiry or changing delivery", () => {
  const now = Date.now();
  const createdAt = new Date(now - 10 * day).toISOString();
  const customerEndsAt = new Date(now + 20 * day).toISOString();
  const rows = refreshRotatingRows([
    { status: "available", createdAt, subscriptionMonths: 1, subscriptionStartedAt: null, expiresAt: null, history: [] },
    { status: "available", createdAt: new Date(now - 100 * day).toISOString(), subscriptionStartedAt: null, expiresAt: null, history: [] },
    { status: "in_use", createdAt, orderId: "o", reservedAt: new Date(now - day).toISOString(), subscriptionStartedAt: new Date(now - day).toISOString(), expiresAt: new Date(now + 89 * day).toISOString(), customerEndsAt, history: [] },
    { status: "available", createdAt, expiresAt: new Date(now - day).toISOString(), history: [] }
  ], now);
  assert.equal(rows[0].status, "available");
  assert.equal(Date.parse(rows[0].expiresAt), now + 20 * day);
  assert.equal(rows[0].subscriptionStartedAt, createdAt);
  assert.equal(rows[1].status, "expired");
  assert.equal(Date.parse(rows[1].expiresAt), now - 10 * day);
  assert.equal(Date.parse(rows[2].expiresAt), now + 80 * day);
  assert.equal(rows[2].customerEndsAt, customerEndsAt);
  assert.equal(rows[2].status, "in_use");
  assert.equal(Date.parse(rows[3].expiresAt), now - day);
  assert.equal(rows[3].status, "expired");
  assert.deepEqual(refreshRotatingRows(rows, now + day), rows);
});

test("unassigned stock expires while waiting and cannot be reserved after restart", async t => {
  let clock = Date.now(); t.mock.method(Date, "now", () => clock);
  const f = fixture(); f.seedRegular({ oneMonth: ["one"], threeMonth: ["three"] });
  await f.stock.moveFromStock(1, 1); await f.stock.moveFromStock(1, 3);
  const original = await f.stock.list();
  clock += 120 * day;
  const stock = f.reopen(), expired = await stock.list();
  assert.ok(expired.every(row => row.status === "expired"));
  assert.deepEqual(expired.map(row => row.expiresAt), original.map(row => row.expiresAt));
  await assert.rejects(stock.reserve(1, { uniqid: "too-late", rotatingDurationDays: 7 }), /Only 0/);
});

test("legacy unstarted clocks use the saved transfer date and persist across refresh and restart", async t => {
  let clock = Date.now(); t.mock.method(Date, "now", () => clock);
  const f = fixture();
  const createdAt = new Date(clock - 8 * day).toISOString();
  f.write([{ id: "legacy", token: "one", status: "available", subscriptionMonths: 1, subscriptionStartedAt: null, expiresAt: null, createdAt, history: [] }]);
  const [first] = await f.stock.list();
  assert.equal(first.subscriptionStartedAt, createdAt);
  assert.equal(Date.parse(first.expiresAt), clock + 22 * day);
  clock += 5 * day;
  const [reopened] = await f.reopen().list();
  assert.equal(reopened.subscriptionStartedAt, first.subscriptionStartedAt);
  assert.equal(reopened.expiresAt, first.expiresAt);
});

test("invalid counts and insufficient source stock leave both inventories unchanged", async () => {
  const { stock, seedRegular, readRegular } = fixture();
  const original = { oneMonth: ["one-month"], threeMonth: ["only-token"] };
  seedRegular(original);
  for (const count of [0, -1, 1.5, "1", 1001]) {
    await assert.rejects(stock.moveFromStock(count), /between 1 and 1000/);
  }
  await assert.rejects(stock.moveFromStock(2), /Only 1/);
  assert.deepEqual(readRegular(), original);
  assert.deepEqual(await stock.list(), []);
});

test("a destination write failure rolls back source removal", async () => {
  const { stock, seedRegular, readRegular, failNextInventoryWrite } = fixture();
  const original = { oneMonth: ["one"], threeMonth: ["three"] };
  seedRegular(original);
  failNextInventoryWrite();
  await assert.rejects(stock.moveFromStock(1), /Inventory write failed/);
  assert.deepEqual(readRegular(), original);
  assert.deepEqual(await stock.list(), []);
  assert.equal((await stock.moveFromStock(1)).accounts.length, 1);
});

test("concurrent moves cannot transfer the same source account twice", async () => {
  const { stock, seedRegular, readRegular } = fixture();
  seedRegular({ oneMonth: [], threeMonth: ["three"] });
  const results = await Promise.allSettled([stock.moveFromStock(1), stock.moveFromStock(1)]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.filter((result) => result.status === "rejected").length, 1);
  assert.equal((await stock.list()).length, 1);
  assert.deepEqual(readRegular().threeMonth, []);
});

test("moving skips identities already in rotating or one-month stock", async () => {
  const { stock, seed, seedRegular, readRegular } = fixture();
  const [original] = await seed(["existing"], later(40));
  seedRegular({ oneMonth: ["one"], threeMonth: ["m:p:existing:2fa", "one", "fresh"] });
  const result = await stock.moveFromStock(1);
  assert.equal(result.accounts.length, 2);
  assert.equal(result.accounts.find((row) => row.id === original.id).expiresAt, original.expiresAt);
  assert.deepEqual(readRegular(), { oneMonth: ["one"], threeMonth: ["m:p:existing:2fa", "one"] });
});

test("concurrent orders cannot reserve the same account", async () => {
  const { stock, seed } = fixture();
  await seed(["only-token"], later(90));
  const results = await Promise.allSettled([
    stock.reserve(1, { uniqid: "order-a" }), stock.reserve(1, { uniqid: "order-b" })
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.filter((result) => result.status === "rejected").length, 1);
  assert.equal((await stock.list())[0].status, "reserved");
});

test("earliest expiry is used first and a failed reservation leaves all accounts untouched", async () => {
  const { stock, seed } = fixture();
  await seed(["long-token"], later(90));
  await seed(["short-token"], later(40));
  await assert.rejects(stock.reserve(3, { uniqid: "too-large" }), /Only 4/);
  assert.equal((await stock.list()).filter((row) => row.status === "available").length, 2);
  assert.deepEqual(await stock.reserve(1, { uniqid: "valid" }), ["short-token"]);
});

test("successful delivery starts 30 days once and automatically becomes available at expiry", async () => {
  const now = Date.now();
  const rows = [{ orderId: "o", orderIndex: 0, status: "reserved", expiresAt: later(90) }];
  const order = { uniqid: "o", dcordResults: [{ status: "success", boosted: true, boostCount: 2 }] };
  syncRotatingOrder(rows, order, now);
  assert.equal(rows[0].status, "in_use");
  assert.equal(Date.parse(rows[0].customerEndsAt), now + BOOST_PERIOD_MS);
  syncRotatingOrder(rows, order, now + day);
  assert.equal(Date.parse(rows[0].customerEndsAt), now + BOOST_PERIOD_MS);
  const expired = refreshRotatingRows(rows, now + BOOST_PERIOD_MS);
  assert.equal(expired[0].status, "available");
  assert.equal(expired[0].orderId, null);
  assert.equal(expired[0].history.length, 1);
  syncRotatingOrder(expired, order, now + BOOST_PERIOD_MS + day);
  assert.equal(expired[0].status, "available");
  assert.equal(expired[0].history.length, 1);
});

test("pending and uncertain deliveries remain reserved; terminal failures need review", () => {
  for (const result of [{ status: "pending" }, { status: "error", transportUncertain: true }, { status: "error", taskPending: true }, { status: "error", providerBlocked: true }]) {
    const rows = [{ orderId: "o", orderIndex: 0, status: "reserved" }];
    syncRotatingOrder(rows, { uniqid: "o", dcordResults: [result] });
    assert.equal(rows[0].status, "reserved");
  }
  const rows = [{ orderId: "o", orderIndex: 0, status: "reserved" }];
  syncRotatingOrder(rows, { uniqid: "o", dcordResults: [{ status: "failed" }] });
  assert.equal(rows[0].status, "review");
});

test("recovery preserves actual delivery time and partial delivery holds the account", () => {
  const now = Date.now();
  const rows = [{ orderId: "o", orderIndex: 0, status: "reserved", expiresAt: later(90) }];
  syncRotatingOrder(rows, { uniqid: "o", dcordResults: [{ status: "partial", boostCount: 1, deliveredAt: new Date(now - 2 * day).toISOString() }] }, now);
  assert.equal(rows[0].status, "in_use");
  assert.equal(Date.parse(rows[0].customerEndsAt), now + 28 * day);
});

test("elapsed periods automatically release and preserve history before the next reservation", async () => {
  const { stock, seed, read, write } = fixture();
  await seed(["token"], later(90));
  await stock.reserve(1, { uniqid: "o", serverName: "Customer" });
  await stock.sync({ uniqid: "o", dcordResults: [{ status: "success", boosted: true }] });
  await assert.rejects(stock.reserve(1, { uniqid: "too-early" }), /Only 0/);
  const elapsed = read(); elapsed[0].customerEndsAt = later(-1); write(elapsed);
  // Reservation itself releases expired periods, even without a panel refresh.
  assert.deepEqual(await stock.reserve(1, { uniqid: "next" }), ["token"]);
  const [released] = await stock.list();
  assert.equal(released.status, "reserved");
  assert.equal(released.orderId, "next");
  assert.equal(released.history[0].orderId, "o");
  await stock.sync({ uniqid: "o", dcordResults: [{ status: "success", boosted: true }] });
  assert.equal((await stock.list())[0].status, "reserved");
});

test("previously persisted review rows with elapsed periods are automatically migrated", async () => {
  const { stock, seed, read, write } = fixture();
  await seed(["token"], later(90));
  await stock.reserve(1, { uniqid: "o" });
  const rows = read();
  Object.assign(rows[0], { status: "review", customerEndsAt: later(-1) });
  write(rows);
  const [released] = await stock.list();
  assert.equal(released.status, "available");
  assert.equal(released.orderId, null);
  assert.equal(released.history[0].orderId, "o");
  assert.equal((await stock.list())[0].history.length, 1);
});

test("releasing an account with too little time retires it instead of reselling", async () => {
  const { stock, seed, read, write } = fixture();
  await seed(["token"], later(40));
  await stock.reserve(1, { uniqid: "o" });
  await stock.sync({ uniqid: "o", dcordResults: [{ status: "success", boosted: true }] });
  const rows = read(); rows[0].expiresAt = later(9); rows[0].customerEndsAt = later(-1); write(rows);
  const [released] = await stock.list();
  assert.equal(released.status, "expired");
  await assert.rejects(stock.reserve(1, { uniqid: "next" }), /Only 0/);
});

test("cancellation stays in separate review pool; legacy saves reject rotating identities", async () => {
  const { stock, seed, settings } = fixture();
  await seed(["token"], later(90));
  await stock.reserve(1, { uniqid: "o" });
  assert.equal(await stock.release("o", ["token"]), 1);
  assert.equal((await stock.list())[0].status, "review");
  await assert.rejects(stock.saveLegacyStock({ oneMonth: ["m:p:token:2fa"], threeMonth: [] }), /Rotating accounts/);
  const original = { oneMonth: ["regular"], threeMonth: ["regular-three"] };
  assert.deepEqual(await stock.saveLegacyStock(original), original);
  assert.deepEqual(JSON.parse(Buffer.from(settings.get("dcord_boost_token_stock"), "base64").toString()), original);
});

test("restart recovers persisted delivery results and orphan reservations", async () => {
  const { stock, seed, orders, read, write } = fixture();
  await seed(["delivered", "orphan"], later(90));
  await stock.reserve(1, { uniqid: "o" });
  await stock.reserve(1, { uniqid: "orphan-order" });
  orders.set("o", { uniqid: "o", status: "COMPLETED", dcordResults: [{ boosted: true, status: "success" }] });
  const rows = read(); rows[1].reservedAt = new Date(Date.now() - 11 * 60_000).toISOString(); write(rows);
  const recovered = await stock.list();
  assert.equal(recovered[0].status, "in_use");
  assert.equal(recovered[1].status, "review");
});

test("an aged reservation cannot submit and a failed setup can be safely rolled back", async () => {
  const { stock, seed, read, write } = fixture();
  await seed(["token"], later(40));
  await stock.reserve(1, { uniqid: "o" });
  assert.equal(await stock.canSubmit("o", "token"), true);
  await stock.abortUnsubmitted("o");
  assert.equal((await stock.list())[0].status, "available");
  await stock.reserve(1, { uniqid: "next" });
  const rows = read(); rows[0].expiresAt = later(29); write(rows);
  assert.equal(await stock.canSubmit("next", "token"), false);
  assert.equal((await stock.list())[0].status, "review");
});

test("concurrent replacement requests cannot reserve two accounts for one slot", async () => {
  const { stock, seed } = fixture();
  await seed(["a", "b"], later(90));
  const results = await Promise.allSettled([stock.reserve(1, { uniqid: "same" }, 2), stock.reserve(1, { uniqid: "same" }, 2)]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal((await stock.list()).filter((row) => row.status === "available").length, 1);
});


test("admin inventory can read complete tokens without exposing fingerprints or changing default redaction", async () => {
  const { stock, seedRegular, read, write } = fixture();
  const token = "mail:pass:complete-account-token:2fa";
  seedRegular({ oneMonth: [], threeMonth: [token] });
  await stock.moveFromStock(1);
  const proxy = "http://user:secret@fixed.example:8080";
  const rows = read(); rows[0].proxy = proxy; write(rows);
  const [admin] = await stock.list({ includeTokens: true });
  assert.equal(admin.token, token);
  assert.equal("proxy" in admin, false);
  assert.equal("fingerprint" in admin, false);
  const [redacted] = await stock.list();
  assert.equal("token" in redacted, false);
  assert.equal("proxy" in redacted, false);
  assert.equal("fingerprint" in redacted, false);
  assert.equal(redacted.redactedToken, admin.redactedToken);
});


test("delivery reserves without proxies and reuses the account after restart", async t => {
  let clock = Date.now(); t.mock.method(Date, "now", () => clock);
  const f = fixture(); f.seedRegular({ oneMonth: [], threeMonth: ["token"] });
  f.settings.set("dcord_rotating_boost_proxies", "legacy-encrypted-data");
  await f.stock.moveFromStock(1);
  assert.deepEqual(await f.stock.reserveForDelivery(1, { uniqid: "first" }), { tokens: ["token"], proxies: [] });
  await f.stock.sync({ uniqid: "first", dcordResults: [{ boosted: true, status: "success" }] });
  clock += BOOST_PERIOD_MS;
  assert.deepEqual(await f.reopen().reserveForDelivery(1, { uniqid: "second" }), { tokens: ["token"], proxies: [] });
  assert.equal(f.settings.get("dcord_rotating_boost_proxies"), "legacy-encrypted-data");
});

test("legacy proxy bindings are neither restored, returned nor required for delivery", async () => {
  const f = fixture(); await f.seed(["unbound", "bound"], later(90));
  const rows = f.read(); rows[1].proxy = "http://secret:password@old.example:8080"; f.write(rows);
  assert.deepEqual(await f.stock.reserveForDelivery(2, { uniqid: "order" }), { tokens: ["unbound", "bound"], proxies: [] });
  assert.ok(!JSON.stringify(await f.stock.list({ includeTokens: true })).includes("old.example"));
  assert.equal(f.read()[0].proxy, undefined);
});

test("proxyless concurrent delivery reservations remain exclusive and writes roll back", async () => {
  const f = fixture(); await f.seed(["token"], later(90));
  f.failNextInventoryWrite();
  await assert.rejects(f.stock.reserveForDelivery(1, { uniqid: "failed" }), /Inventory write failed/);
  assert.equal(f.read()[0].status, "available");
  const results = await Promise.allSettled([f.stock.reserveForDelivery(1, { uniqid: "a" }), f.stock.reserveForDelivery(1, { uniqid: "b" })]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
});

test("check claims prevent simultaneous submissions and persist results without changing assignment", async () => {
  const f = fixture(); const [row] = await f.seed(["token"], later(90));
  await f.stock.reserveForDelivery(1, { uniqid: "active" });
  const before = f.read()[0]; let calls = 0;
  const client = { createTokenCheck: async () => { calls++; return "job"; }, getTokenCheck: async () => ({ status: "valid", nitroDays: 55, boostFree: 0 }) };
  const service = createRotatingTokenChecker({ stock: f.stock, client });
  const results = await Promise.allSettled([service.start(row.id), service.start(row.id)]);
  assert.equal(calls, 1); assert.equal(results.filter(result => result.status === "rejected")[0].reason.statusCode, 409);
  await createRotatingTokenChecker({ stock: f.reopen(), client }).refresh();
  const after = f.read()[0]; const { tokenCheck, ...assignment } = after;
  assert.deepEqual(assignment, before); assert.equal(tokenCheck.status, "valid"); assert.equal(tokenCheck.boostFree, 0);
  const publicResult = (await f.stock.list())[0].tokenCheck;
  assert.ok(!("jobId" in publicResult)); assert.ok(!("requestId" in publicResult)); assert.ok(!("polledAt" in publicResult));
});

test("a fresh Valid check frees failed review and stale Reserved assignments without resetting Nitro", async () => {
  for (const status of ["review", "reserved"]) {
    const f = fixture(); const [account] = await f.seed(["token"], later(81));
    const order = { uniqid: "failed", status: "ERROR", rotatingDurationDays: 14, dcordResults: [{ status: "error", boostCount: 0, boost: false, boosted: false, dcordTaskStatus: "failed" }] };
    f.orders.set(order.uniqid, order);
    await f.stock.reserveForDelivery(1, order);
    if (status === "review") await f.stock.sync(order);
    const before = f.read()[0];
    const client = { createTokenCheck: async () => "check", getTokenCheck: async () => ({ status: "valid", nitroDays: 81 }) };
    const checker = createRotatingTokenChecker({ stock: f.stock, client });
    await checker.start(account.id); await checker.refresh();
    const row = f.read()[0];
    assert.equal(row.status, "available");
    assert.equal(row.tokenCheck.status, "valid");
    for (const key of ["orderId", "orderIndex", "reservedAt", "serverId", "startedAt", "customerEndsAt", "rotatingDurationDays"]) assert.equal(row[key], null);
    for (const key of ["id", "token", "subscriptionStartedAt", "expiresAt"]) assert.equal(row[key], before[key]);
    assert.deepEqual(row.history, before.history, "failed checks do not become successful customer deliveries");
    assert.equal(order.dcordResults[0].status, "error");
    assert.equal((await f.stock.list())[0].status, "available");
  }
});

test("Valid cannot free pending, uncertain, processing or partially delivered assignments", async () => {
  for (const patch of [{ status: "queued" }, { status: "verifying" }, { taskPending: true }, { transportUncertain: true }, { dcordTaskStatus: "running" }, { boostCount: 1 }, { slots: 1 }, { boost: true }, { boosted: true }, { orderStatus: "PROCESS" }]) {
    const f = fixture(); const [account] = await f.seed(["token"], later(81));
    const order = { uniqid: "active", status: patch.orderStatus || "ERROR", dcordResults: [{ status: "error", boostCount: 0, ...patch }] };
    f.orders.set(order.uniqid, order);
    await f.stock.reserveForDelivery(1, order);
    const rows = f.read(); rows[0].status = "review"; f.write(rows);
    const checker = createRotatingTokenChecker({ stock: f.stock, client: { createTokenCheck: async () => "check", getTokenCheck: async () => ({ status: "valid" }) } });
    await checker.start(account.id); await checker.refresh();
    assert.equal(f.read()[0].status, "review");
    assert.equal(f.read()[0].orderId, order.uniqid);
  }
});

test("Valid keeps an ongoing customer's successful delivery In use", async () => {
  const f = fixture(); const [account] = await f.seed(["token"], later(81));
  const order = { uniqid: "delivered", status: "COMPLETED", rotatingDurationDays: 14, dcordResults: [{ status: "joined + boosted", boosted: true, boostCount: 2 }] };
  f.orders.set(order.uniqid, order);
  await f.stock.reserveForDelivery(1, order); await f.stock.sync(order);
  const before = f.read()[0];
  const checker = createRotatingTokenChecker({ stock: f.stock, client: { createTokenCheck: async () => "check", getTokenCheck: async () => ({ status: "valid" }) } });
  await checker.start(account.id); await checker.refresh();
  const { tokenCheck, ...after } = f.read()[0];
  assert.equal(tokenCheck.status, "valid"); assert.deepEqual(after, before);
});

test("non-Valid checks leave failed accounts in review", async () => {
  for (const status of ["invalid", "locked", "error", "running"]) {
    const f = fixture(); const [account] = await f.seed(["token"], later(81));
    const order = { uniqid: "failed", status: "ERROR", dcordResults: [{ status: "error", boostCount: 0 }] };
    f.orders.set(order.uniqid, order);
    await f.stock.reserveForDelivery(1, order); await f.stock.sync(order);
    const checker = createRotatingTokenChecker({ stock: f.stock, client: { createTokenCheck: async () => "check", getTokenCheck: async () => ({ status }) } });
    await checker.start(account.id); await checker.refresh();
    assert.equal(f.read()[0].status, "review");
  }
});

test("bulk Valid checks release only failed accounts and keep active reservations", async () => {
  const f = fixture(); const accounts = await f.seed(["one", "two", "active"], later(81));
  for (let index = 0; index < accounts.length; index++) {
    const order = { uniqid: `order-${index}`, status: index === 2 ? "PROCESS" : "ERROR", dcordResults: [{ status: index === 2 ? "queued" : "error", boostCount: 0 }] };
    f.orders.set(order.uniqid, order);
    await f.stock.reserveForDelivery(1, order); await f.stock.sync(order);
  }
  const checker = createRotatingTokenChecker({ stock: f.stock, client: { createTokenChecks: async () => "batch", getTokenChecks: async () => [{ status: "valid" }, { status: "invalid" }, { status: "valid" }] } });
  await checker.startMany(accounts.map(row => row.id)); await checker.refresh();
  assert.deepEqual(f.read().map(row => row.status), ["available", "review", "reserved"]);
});

test("a retry started during token checking keeps its reservation when Valid arrives", async () => {
  const f = fixture(); const [account] = await f.seed(["token"], later(81));
  const order = { uniqid: "failed", status: "ERROR", dcordResults: [{ status: "error", boostCount: 0 }] };
  f.orders.set(order.uniqid, order);
  await f.stock.reserveForDelivery(1, order); await f.stock.sync(order);
  const checker = createRotatingTokenChecker({ stock: f.stock, client: { createTokenCheck: async () => "check", getTokenCheck: async () => {
    await f.stock.retryFailed(order, "token", 0);
    f.orders.set(order.uniqid, { ...order, status: "PROCESS", dcordResults: [{ status: "queued" }] });
    return { status: "valid" };
  } } });
  await checker.start(account.id); await checker.refresh();
  assert.equal(f.read()[0].status, "reserved");
  assert.equal(f.read()[0].tokenCheck.status, "valid");
});

test("Valid frees an account already replaced without releasing its successful replacement", async () => {
  const f = fixture(); const accounts = await f.seed(["failed", "replacement"], later(81));
  const order = { uniqid: "order", status: "ERROR", dcordResults: [{ status: "error", boostCount: 0 }] };
  f.orders.set(order.uniqid, order);
  await f.stock.reserveForDelivery(1, order); await f.stock.sync(order);
  await f.stock.reserveForDelivery(1, order);
  const delivered = { ...order, status: "COMPLETED", dcordResults: [{ status: "joined + boosted", boosted: true, boostCount: 2 }] };
  f.orders.set(order.uniqid, delivered); await f.stock.sync(delivered);
  const replacement = f.read()[1];
  const checker = createRotatingTokenChecker({ stock: f.stock, client: { createTokenCheck: async () => "check", getTokenCheck: async () => ({ status: "valid" }) } });
  await checker.start(accounts[0].id); await checker.refresh();
  assert.equal(f.read()[0].status, "available");
  assert.deepEqual(f.read()[1], replacement);
});

test("Valid respects remaining subscription time and safely releases cancelled zero-boost assignments", async () => {
  for (const days of [5, 81]) {
    const f = fixture(); const [account] = await f.seed(["token"], later(81));
    const order = { uniqid: "cancelled", status: "CANCELLED", dcordResults: [{ status: "returned", boostCount: 0, returnedToStock: true }] };
    f.orders.set(order.uniqid, order);
    await f.stock.reserveForDelivery(1, order); await f.stock.release(order.uniqid, ["token"]);
    const rows = f.read(); rows[0].expiresAt = later(days); f.write(rows);
    const checker = createRotatingTokenChecker({ stock: f.stock, client: { createTokenCheck: async () => "check", getTokenCheck: async () => ({ status: "valid" }) } });
    await checker.start(account.id); await checker.refresh();
    assert.equal(f.read()[0].status, days === 5 ? "expired" : "available");
  }
});

test("a stale Valid response cannot release an account claimed by a newer check", async () => {
  const f = fixture(); const [account] = await f.seed(["token"], later(81));
  const order = { uniqid: "failed", status: "ERROR", dcordResults: [{ status: "error", boostCount: 0 }] };
  f.orders.set(order.uniqid, order);
  await f.stock.reserveForDelivery(1, order); await f.stock.sync(order);
  const checker = createRotatingTokenChecker({ stock: f.stock, client: { createTokenCheck: async () => "old-check", getTokenCheck: async () => {
    await f.stock.withAccount(account.id, row => { row.tokenCheck = { status: "running", requestId: "new-claim", jobId: "new-check" }; });
    return { status: "valid" };
  } } });
  await checker.start(account.id); await checker.refresh();
  assert.equal(f.read()[0].status, "review");
  assert.equal(f.read()[0].tokenCheck.jobId, "new-check");
});

test("a failed inventory save rolls back Valid recovery and the saved check can safely retry", async () => {
  const f = fixture(); const [account] = await f.seed(["token"], later(81));
  const order = { uniqid: "failed", status: "ERROR", dcordResults: [{ status: "error", boostCount: 0 }] };
  f.orders.set(order.uniqid, order);
  await f.stock.reserveForDelivery(1, order); await f.stock.sync(order);
  let clock = Date.now(), fail = true;
  const checker = createRotatingTokenChecker({ stock: f.stock, now: () => clock, client: { createTokenCheck: async () => "check", getTokenCheck: async () => {
    if (fail) { f.failNextInventoryWrite(); fail = false; }
    return { status: "valid" };
  } } });
  await checker.start(account.id); await checker.refresh();
  assert.equal(f.read()[0].status, "review");
  assert.equal(f.read()[0].orderId, order.uniqid);
  clock += 5000; await checker.refresh();
  assert.equal(f.read()[0].status, "available");
  assert.equal(f.read()[0].tokenCheck.jobId, "check");
});

test("poll failures keep the saved job and can recover without resubmission", async () => {
  const f = fixture(); const [row] = await f.seed(["token"], later(90)); let clock = Date.now(); let calls = 0; let fail = true;
  const client = { createTokenCheck: async () => { calls++; return "job"; }, getTokenCheck: async id => { assert.equal(id, "job"); if (fail) throw new Error("offline"); return { status: "invalid" }; } };
  const service = createRotatingTokenChecker({ stock: f.stock, client, now: () => clock });
  await service.start(row.id); await service.refresh(); assert.equal(f.read()[0].tokenCheck.status, "running");
  await assert.rejects(service.start(row.id), { statusCode: 409 });
  fail = false; clock += 5000; await service.refresh();
  assert.equal(f.read()[0].tokenCheck.status, "invalid"); assert.equal(f.read()[0].status, "available"); assert.equal(calls, 1);
});

test("unconfirmed and interrupted submissions do not immediately consume another check", async () => {
  const f = fixture(); const [row] = await f.seed(["token"], later(90)); let clock = Date.now(); let calls = 0;
  const service = createRotatingTokenChecker({ stock: f.stock, now: () => clock, client: { createTokenCheck: async () => { calls++; throw Object.assign(new Error("network"), { uncertain: true }); } } });
  await assert.rejects(service.start(row.id)); await assert.rejects(service.start(row.id), { statusCode: 409 }); assert.equal(calls, 1);
  clock += 600001; await assert.rejects(service.start(row.id)); assert.equal(calls, 2);
  const rows = f.read(); rows[0].tokenCheck.status = "submitting"; f.write(rows);
  clock += 61000; await service.refresh(); assert.equal(f.read()[0].tokenCheck.status, "unknown");
});

test("an accepted check survives one transient job-ID persistence failure", async () => {
  const f = fixture(); const [row] = await f.seed(["token"], later(90));
  const service = createRotatingTokenChecker({ stock: f.stock, client: { createTokenCheck: async () => { f.failNextInventoryWrite(); return "job"; } } });
  await service.start(row.id); assert.equal(f.read()[0].tokenCheck.jobId, "job"); assert.equal(f.read()[0].tokenCheck.status, "running");
});


test("bulk removal handles every state together, deduplicates IDs and preserves unselected accounts and orders", async () => {
  const f = fixture(); const rows = await f.seed(["one", "two", "three", "four", "five", "keep"], later(90));
  const saved = f.read(); ["available", "reserved", "in_use", "review", "expired"].forEach((status, index) => Object.assign(saved[index], { status, orderId: "order", orderIndex: index, customerEndsAt: later(20) })); f.write(saved);
  const order = { uniqid: "order", added: 10 }; f.orders.set("order", order);
  let callbacks = 0;
  const ids = rows.slice(0, 5).map(row => row.id);
  const result = await f.stock.removeMany([...ids, ids[0]], async selected => { callbacks++; assert.equal(selected.length, 5); return { config: { accounts: [] }, removedIds: ["legacy-profile"] }; });
  assert.deepEqual(result.removedAccountIds, ids); assert.deepEqual(result.removedIds, ["legacy-profile"]); assert.equal(callbacks, 1);
  assert.deepEqual((await f.stock.list()).map(row => row.id), [rows[5].id]); assert.deepEqual(f.orders.get("order"), order);
  assert.deepEqual((await f.stock.removeMany(ids)).removedAccountIds, []);
});

test("invalid bulk requests and cleanup/write failures leave the full inventory intact", async () => {
  const f = fixture(); const rows = await f.seed(["one", "two"], later(90)); const ids = rows.map(row => row.id);
  for (const input of [undefined, [], [123], [""], Array(5001).fill("id")]) await assert.rejects(f.stock.removeMany(input), { statusCode: 400 });
  await assert.rejects(f.stock.removeMany(ids, async () => { throw new Error("cleanup failed"); }), /cleanup failed/);
  f.failNextInventoryWrite(); await assert.rejects(f.stock.removeMany(ids), /Inventory write failed/);
  assert.deepEqual((await f.stock.list()).map(row => row.id), ids);
});

test("bulk checks skip pending accounts, create one shared job and fetch it once per refresh", async () => {
  const f = fixture(); const rows = await f.seed(["one", "two", "pending"], later(90));
  const saved = f.read(); saved[2].tokenCheck = { status: "running", jobId: "previous", requestId: "previous-claim", startedAt: new Date().toISOString() }; f.write(saved);
  let creates = 0, polls = 0;
  const client = { createTokenChecks: async tokens => { creates++; assert.deepEqual(tokens, ["one", "two"]); return "bulk"; }, getTokenChecks: async (job, tokens) => { polls++; assert.equal(job, "bulk"); assert.deepEqual(tokens, ["one", "two"]); return [{ status: "valid" }, { status: "locked" }]; }, getTokenCheck: async () => ({ status: "running" }) };
  const service = createRotatingTokenChecker({ stock: f.stock, client });
  assert.deepEqual(await service.startMany(rows.map(row => row.id)), { queued: true, submitted: 2, skipped: 1 });
  assert.deepEqual(await service.startMany(rows.map(row => row.id)), { queued: false, submitted: 0, skipped: 3 });
  await service.refresh(); assert.equal(creates, 1); assert.equal(polls, 1);
  assert.deepEqual(f.read().map(row => row.tokenCheck.status), ["valid", "locked", "running"]);
  await service.refresh(); assert.equal(polls, 1);
});

test("overlapping bulk checks cannot submit the same account twice and invalid batches never submit", async () => {
  const f = fixture(); const rows = await f.seed(["one", "two", "three"], later(90)); const submitted = [];
  const client = { createTokenCheck: async token => { submitted.push(token); return "job-single"; }, createTokenChecks: async tokens => { submitted.push(...tokens); return "job-bulk"; } };
  const service = createRotatingTokenChecker({ stock: f.stock, client });
  await assert.rejects(service.startMany([]), { statusCode: 400 });
  await assert.rejects(service.startMany([rows[0].id, "missing"]), { statusCode: 404 });
  assert.equal(submitted.length, 0); assert.equal(f.read()[0].tokenCheck, undefined);
  await Promise.all([service.startMany([rows[0].id, rows[1].id]), service.startMany([rows[1].id, rows[2].id])]);
  assert.deepEqual(submitted.sort(), ["one", "three", "two"]);
});

test("bulk polling can finish after selected accounts are removed without restoring them", async () => {
  const f = fixture(); const rows = await f.seed(["one", "two"], later(90));
  const client = { createTokenChecks: async () => "bulk", getTokenChecks: async () => { await f.stock.removeMany(rows.map(row => row.id)); return [{ status: "valid" }, { status: "valid" }]; } };
  const service = createRotatingTokenChecker({ stock: f.stock, client });
  await service.startMany(rows.map(row => row.id)); await service.refresh(); assert.deepEqual(await f.stock.list(), []);
});

test("failed delivery retries reuse the original Rotating reservation and start support on success", async t => {
  let clock = Date.now(); t.mock.method(Date, "now", () => clock);
  const f = fixture(); await f.seed(["same-account"], later(90));
  const order = { uniqid: "retry-order", rotatingDurationDays: 14, dcordResults: [{ status: "error", boostCount: 0 }] };
  await f.stock.reserveForDelivery(1, order);
  await f.stock.sync(order);
  const before = f.read()[0];
  assert.equal(before.status, "review");
  clock += day;
  await f.stock.retryFailed(order, "same-account", 0);
  const retried = f.read()[0];
  assert.equal(retried.status, "reserved");
  for (const key of ["id", "token", "orderId", "orderIndex", "expiresAt", "subscriptionStartedAt", "reservedAt", "rotatingDurationDays"]) assert.equal(retried[key], before[key]);
  assert.equal(await f.stock.canSubmit(order.uniqid, "same-account"), true);
  await f.stock.sync({ ...order, dcordResults: [{ boosted: true, boostCount: 2, deliveredAt: new Date(clock).toISOString() }] });
  assert.equal(Date.parse(f.read()[0].customerEndsAt), clock + 14 * day);
  assert.equal(f.read()[0].expiresAt, before.expiresAt);
  await assert.rejects(f.stock.retryFailed(order, "same-account", 0), /no longer assigned/);
});

test("Rotating retry rejects a different account, changed slot and insufficient remaining subscription", async () => {
  const f = fixture(); await f.seed(["same-account"], later(90));
  const order = { uniqid: "retry-order", rotatingDurationDays: 14, dcordResults: [{ status: "error", boostCount: 0 }] };
  await f.stock.reserveForDelivery(1, order); await f.stock.sync(order);
  await assert.rejects(f.stock.retryFailed(order, "other-account", 0), /no longer assigned/);
  await assert.rejects(f.stock.retryFailed(order, "same-account", 1), /no longer assigned/);
  const rows = f.read(); rows[0].expiresAt = later(5); f.write(rows);
  await assert.rejects(f.stock.retryFailed(order, "same-account", 0), /insufficient subscription/);
  assert.equal(f.read()[0].status, "review");
});

test("chosen day periods survive reservation, delivery, restart and automatic reuse without resetting the subscription", async t => {
  let clock = Date.now(); t.mock.method(Date, "now", () => clock);
  for (const days of [7, 14, 30, 45, 87]) {
    const f = fixture(); await f.seed(["token"], later(90));
    const order = { uniqid: `order-${days}`, rotatingDurationDays: days, dcordResults: [{ boosted: true, deliveredAt: new Date(clock).toISOString() }] };
    f.orders.set(order.uniqid, order);
    await f.stock.reserveForDelivery(1, order);
    assert.equal(f.read()[0].rotatingDurationDays, days);
    const subscriptionEnd = f.read()[0].expiresAt;
    await f.stock.sync(order);
    const endsAt = clock + days * day;
    assert.equal(Date.parse(f.read()[0].customerEndsAt), endsAt);
    clock += day;
    assert.equal(Date.parse((await f.reopen().list())[0].customerEndsAt), endsAt);
    clock = endsAt;
    const [released] = await f.reopen().list();
    assert.equal(released.status, days === 87 ? "expired" : "available");
    assert.equal(released.history[0].rotatingDurationDays, days);
    assert.equal(released.expiresAt, subscriptionEnd);
    assert.equal(released.orderId, null);
  }
});

test("shorter orders reuse accounts below the old 33-day threshold while longer orders require their full buffered period", async t => {
  const clock = Date.now(); t.mock.method(Date, "now", () => clock);
  const f = fixture(); await f.seed(["token"], later(20));
  const rows = f.read(); rows[0].status = "expired"; f.write(rows);
  const [available] = await f.stock.list();
  assert.equal(available.status, "available");
  assert.equal(isRotatingAccountAvailable(available, 7), true);
  assert.equal(isRotatingAccountAvailable(available, 14), true);
  assert.equal(isRotatingAccountAvailable(available, 30), false);
  await assert.rejects(f.stock.reserveForDelivery(1, { uniqid: "long", rotatingDurationDays: 30 }), /Only 0.*30 days/);
  assert.equal(f.read()[0].orderId, undefined);
  assert.deepEqual((await f.stock.reserveForDelivery(1, { uniqid: "short", rotatingDurationDays: 14 })).tokens, ["token"]);
});

test("availability enforces exact buffer boundaries and rejects invalid expiry data", () => {
  const now = Date.now();
  for (const days of [7, 14, 30, 87]) {
    const row = { status: "available", expiresAt: new Date(now + (days + 3) * day).toISOString() };
    assert.equal(isRotatingAccountAvailable(row, days, now), true);
    assert.equal(isRotatingAccountAvailable(row, days, now + 1), false);
    assert.equal(isRotatingAccountAvailable({ ...row, status: "reserved" }, days, now), false);
  }
  assert.equal(isRotatingAccountAvailable({ status: "available", expiresAt: "invalid" }, 7, now), false);
  assert.equal(isRotatingAccountAvailable({ status: "available", expiresAt: null, subscriptionMonths: 3 }, 7, now), false);
});

test("invalid custom periods fail atomically and missing legacy periods still reserve 30 days", async () => {
  const f = fixture(); await f.seed(["token"], later(90));
  const before = f.read();
  for (const days of [0, 6, 88, 7.5, "14", null, NaN]) {
    await assert.rejects(f.stock.reserveForDelivery(1, { uniqid: "invalid", rotatingDurationDays: days }), { statusCode: 400 });
    assert.deepEqual(f.read(), before);
  }
  await f.stock.reserveForDelivery(1, { uniqid: "legacy" });
  assert.equal(f.read()[0].rotatingDurationDays, 30);
});

test("dispatch and replacements use the reserved period and aborting clears only the unused assignment", async () => {
  const f = fixture(); await f.seed(["token"], later(20));
  await f.stock.reserveForDelivery(1, { uniqid: "custom", rotatingDurationDays: 14 }, 2);
  assert.equal(await f.stock.canSubmit("custom", "token"), true);
  assert.equal(f.read()[0].orderIndex, 2);
  const rows = f.read(); rows[0].expiresAt = later(13); f.write(rows);
  assert.equal(await f.stock.canSubmit("custom", "token"), false);
  const fresh = fixture(); await fresh.seed(["new-token"], later(90));
  await fresh.stock.reserveForDelivery(1, { uniqid: "unused", rotatingDurationDays: 7 });
  await fresh.stock.abortUnsubmitted("unused");
  assert.equal(fresh.read()[0].rotatingDurationDays, null);
  await fresh.stock.reserveForDelivery(1, { uniqid: "next", rotatingDurationDays: 14 });
  assert.equal(fresh.read()[0].rotatingDurationDays, 14);
});

test("existing started assignments retain their saved end time when a different duration appears in an order snapshot", () => {
  const now = Date.now();
  const startedAt = new Date(now).toISOString();
  const customerEndsAt = new Date(now + 30 * day).toISOString();
  const rows = [{ orderId: "legacy", orderIndex: 0, status: "in_use", startedAt, customerEndsAt, expiresAt: later(90) }];
  syncRotatingOrder(rows, { uniqid: "legacy", rotatingDurationDays: 7, dcordResults: [{ boosted: true }] }, now + day);
  assert.equal(rows[0].customerEndsAt, customerEndsAt);
});
