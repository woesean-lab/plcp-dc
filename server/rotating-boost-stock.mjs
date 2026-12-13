import crypto from "node:crypto";
import { shuffleSelectedBoostStock } from "./boost-stock-shuffle.mjs";
import { publicTokenCheck } from "./rotating-token-check.mjs";
import { ROTATING_DAY_MS, ROTATING_DEFAULT_DAYS, ROTATING_MIN_DAYS, ROTATING_MAX_DAYS, ROTATING_BUFFER_DAYS, ROTATING_SUBSCRIPTION_DAYS, getRotatingDurationDays, getRotatingSubscriptionDays, isValidRotatingDurationDays, isRotatingAccountAvailable } from "../shared/rotating-duration.mjs";

export const BOOST_PERIOD_MS = ROTATING_DEFAULT_DAYS * ROTATING_DAY_MS;
export const BOOST_BUFFER_MS = ROTATING_BUFFER_DAYS * ROTATING_DAY_MS;
export const BOOST_SUBSCRIPTION_MS = ROTATING_SUBSCRIPTION_DAYS * ROTATING_DAY_MS;
export const tokenIdentity = (token) => {
  const parts = String(token).trim().split(":");
  return parts.length >= 3 ? parts[2] : parts[0];
};
const fingerprint = (token) => crypto.createHash("sha256").update(tokenIdentity(token)).digest("hex");
const fail = (message) => { throw Object.assign(new Error(message), { statusCode: 409 }); };
const legacyStockKey = "dcord_boost_token_stock";
const legacyStockPools = [[1, "oneMonth"], [3, "threeMonth"]];
const legacyTokenLine = token => token.trim().replace(/^(?:recovered\|\s*)+/i, "");
export const legacyTokenCheckId = (duration, token) => `${duration}:${crypto.createHash("sha256").update(legacyTokenLine(token)).digest("hex")}`;

function legacyTokenCheckRows(stock) {
  return legacyStockPools.flatMap(([duration, key]) => {
    const tokens = new Set((stock[key] ?? []).map(legacyTokenLine).filter(Boolean));
    return [...tokens].map(token => {
      const id = legacyTokenCheckId(duration, token);
      return { id, duration, token, tokenCheck: stock.tokenChecks?.[id] };
    });
  });
}

const legacyChecksById = rows => Object.fromEntries(rows.filter(row => row.tokenCheck).map(row => [row.id, row.tokenCheck]));

function finishAssignment(row, now) {
  row.history = [...(row.history ?? []), {
    orderId: row.orderId, serverName: row.serverName, reservedAt: row.reservedAt, startedAt: row.startedAt,
    customerEndsAt: row.customerEndsAt, rotatingDurationDays: getRotatingDurationDays(row), releasedAt: new Date(now).toISOString()
  }];
  Object.assign(row, {
    status: Date.parse(row.expiresAt) >= now + ROTATING_MIN_DAYS * ROTATING_DAY_MS + BOOST_BUFFER_MS ? "available" : "expired",
    orderId: null, orderIndex: null, serverName: null, serverId: null,
    reservedAt: null, startedAt: null, customerEndsAt: null, rotatingDurationDays: null
  });
}

export function refreshRotatingRows(rows, now = Date.now()) {
  return rows.map((row) => {
    // createdAt is the transfer time. Backfill old first-use clocks without
    // extending an existing expiry or changing a customer's delivery period.
    const period = getRotatingSubscriptionDays(row) * ROTATING_DAY_MS;
    const knownStarts = [row.createdAt, row.subscriptionStartedAt].map(Date.parse).filter(Number.isFinite);
    const previousExpiry = Date.parse(row.expiresAt);
    const assignments = [row.reservedAt, row.startedAt, ...(row.history ?? []).flatMap(item => [item.reservedAt, item.startedAt])]
      .map(Date.parse).filter(Number.isFinite);
    const start = knownStarts.length ? Math.min(...knownStarts)
      : Number.isFinite(previousExpiry) ? previousExpiry - period
      : assignments.length ? Math.min(...assignments) : now;
    const subscriptionStartedAt = new Date(start).toISOString();
    const expiresAt = new Date(Math.min(start + period, Number.isFinite(previousExpiry) ? previousExpiry : Infinity)).toISOString();
    if (row.subscriptionStartedAt !== subscriptionStartedAt || row.expiresAt !== expiresAt) {
      row = { ...row, subscriptionStartedAt, expiresAt };
    }
    if (["in_use", "review"].includes(row.status) && Date.parse(row.customerEndsAt) <= now) {
      const released = { ...row };
      finishAssignment(released, now);
      return released;
    }
    if (["available", "expired"].includes(row.status) && row.expiresAt) {
      const status = Date.parse(row.expiresAt) >= now + ROTATING_MIN_DAYS * ROTATING_DAY_MS + BOOST_BUFFER_MS ? "available" : "expired";
      if (status !== row.status) return { ...row, status };
    }
    return row;
  });
}

export function syncRotatingOrder(rows, order, now = Date.now()) {
  for (const row of rows) {
    if (row.orderId !== order.uniqid || !["reserved", "in_use"].includes(row.status)) continue;
    const result = order.dcordResults?.[row.orderIndex];
    if (!result) continue;
    if (result.boosted || Number(result.boostCount) > 0) {
      if (!row.startedAt) {
        const deliveredAt = Date.parse(result.deliveredAt);
        const startedAt = Number.isFinite(deliveredAt) ? Math.min(deliveredAt, now) : now;
        row.startedAt = new Date(startedAt).toISOString();
        row.rotatingDurationDays = getRotatingDurationDays(row.rotatingDurationDays == null ? order : row);
        row.customerEndsAt = new Date(startedAt + row.rotatingDurationDays * ROTATING_DAY_MS).toISOString();
      }
      row.status = "in_use";
      if (Date.parse(row.customerEndsAt) <= now) finishAssignment(row, now);
    } else if (!["queued", "joining", "processing", "verifying", "pending"].includes(String(result.status).toLowerCase()) && !result.taskPending && !result.transportUncertain && !result.providerBlocked) {
      row.status = "review";
    }
  }
}

// One encrypted inventory, protected by a PostgreSQL transaction lock across replicas.
export function createRotatingBoostStock({ pool, encrypt, decrypt }) {
  const key = "dcord_rotating_boost_stock";
  async function reserveRows(rows, count, order, offset) {
    if (!Number.isSafeInteger(count) || count < 1) fail("Choose a valid account count.");
    const days = order.rotatingDurationDays === undefined ? ROTATING_DEFAULT_DAYS : order.rotatingDurationDays;
    if (!isValidRotatingDurationDays(days)) throw Object.assign(new Error(`Choose a Rotating duration between ${ROTATING_MIN_DAYS} and ${ROTATING_MAX_DAYS} whole days.`), { statusCode: 400 });
    if (rows.some((row) => row.orderId === order.uniqid && row.orderIndex >= offset && row.orderIndex < offset + count && ["reserved", "in_use"].includes(row.status))) {
      fail("These order slots already have reserved accounts.");
    }
    const now = Date.now();
    const available = rows.filter((row) => isRotatingAccountAvailable(row, days, now))
      .sort((a, b) => ((a.expiresAt ? Date.parse(a.expiresAt) : Infinity) - (b.expiresAt ? Date.parse(b.expiresAt) : Infinity))
        || getRotatingSubscriptionDays(a) - getRotatingSubscriptionDays(b));
    if (available.length < count) fail(`Only ${available.length * 2} rotating boosts are available for ${days} days.`);
    const selected = available.slice(0, count);
    selected.forEach((row, index) => Object.assign(row, {
      status: "reserved", orderId: order.uniqid, orderIndex: offset + index,
      serverName: order.serverName, serverId: order.serverId, reservedAt: new Date(now).toISOString(),
      startedAt: null, customerEndsAt: null, rotatingDurationDays: days
    }));
    return { tokens: selected.map((row) => row.token), proxies: [] };
  }
  async function withInventoryLock(operation) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(73190452)");
      const value = await operation(client);
      await client.query("COMMIT");
      return value;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }
  function writeSetting(client, settingKey, value) {
    return client.query(
      `INSERT INTO app_settings (setting_key, encrypted_value, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (setting_key) DO UPDATE SET encrypted_value = EXCLUDED.encrypted_value, updated_at = NOW()`,
      [settingKey, encrypt(JSON.stringify(value))]
    );
  }
  async function mutate(operation) {
    return withInventoryLock(async client => {
      const result = await client.query("SELECT encrypted_value FROM app_settings WHERE setting_key = $1", [key]);
      const rows = refreshRotatingRows(result.rows[0] ? JSON.parse(decrypt(result.rows[0].encrypted_value)) : []);
      const value = await operation(rows, client);
      await writeSetting(client, key, rows);
      return value;
    });
  }
  async function readLegacyStock(client, lock = false) {
    const result = await client.query(
      lock ? "SELECT encrypted_value FROM app_settings WHERE setting_key = $1 FOR UPDATE" : "SELECT encrypted_value FROM app_settings WHERE setting_key = $1",
      [legacyStockKey]
    );
    return result.rows[0] ? JSON.parse(decrypt(result.rows[0].encrypted_value)) : {};
  }
  function writeLegacyStock(client, stock, tokenChecks) {
    const checks = tokenChecks ? legacyChecksById(legacyTokenCheckRows({ ...stock, tokenChecks })) : {};
    return writeSetting(client, legacyStockKey, Object.keys(checks).length ? { ...stock, tokenChecks: checks } : stock);
  }
  const publicRows = (rows, includeTokens = false) => rows.map(({ token, proxy: _proxy, fingerprint: _fingerprint, tokenCheck, ...row }) => ({ ...row, ...(tokenCheck ? { tokenCheck: publicTokenCheck(tokenCheck) } : {}), ...(includeTokens ? { token } : {}), redactedToken: `${tokenIdentity(token).slice(0, 6)}…${tokenIdentity(token).slice(-4)}` }));
  return {
    withAccounts: (operation) => mutate(operation),
    withLegacyStockCheckRows: (operation) => withInventoryLock(async client => {
      const stock = await readLegacyStock(client, true);
      const rows = legacyTokenCheckRows(stock);
      const previous = JSON.stringify(stock.tokenChecks ?? {});
      const value = await operation(rows);
      const tokenChecks = legacyChecksById(rows);
      if (JSON.stringify(tokenChecks) !== previous) await writeSetting(client, legacyStockKey, { ...stock, tokenChecks });
      return value;
    }),
    listLegacyStockChecks: async () => legacyTokenCheckRows(await readLegacyStock(pool))
      .filter(row => row.tokenCheck)
      .map(({ duration, token, tokenCheck }) => ({ duration, token, check: publicTokenCheck(tokenCheck) })),
    withAccount: (id, operation) => mutate(async (rows, client) => {
      const row = rows.find((item) => item.id === id);
      if (!row) throw Object.assign(new Error("Rotating account could not be found."), { statusCode: 404 });
      return operation(row, client);
    }),
    remove: (id, beforeRemove = async () => {}) => mutate(async (rows, client) => {
      const index = rows.findIndex((item) => item.id === id);
      if (index < 0) throw Object.assign(new Error("Rotating account could not be found."), { statusCode: 404 });
      const row = rows[index];
      const result = await beforeRemove(row, client);
      rows.splice(index, 1);
      return result;
    }),
    removeMany: (ids, beforeRemove = async () => ({})) => mutate(async (rows, client) => {
      if (!Array.isArray(ids) || !ids.length || ids.length > 5000 || ids.some(id => typeof id !== "string" || !id.trim() || id.length > 128)) {
        throw Object.assign(new Error("Select between 1 and 5000 accounts to remove."), { statusCode: 400 });
      }
      const selected = new Set(ids);
      const removed = rows.filter(row => selected.has(row.id));
      const result = removed.length ? await beforeRemove(removed, client) : {};
      for (let index = rows.length - 1; index >= 0; index--) if (selected.has(rows[index].id)) rows.splice(index, 1);
      return { ...result, removedAccountIds: removed.map(row => row.id) };
    }),
    list: ({ includeTokens = false } = {}) => mutate(async (rows, client) => {
      const ids = [...new Set(rows.filter((row) => row.status === "reserved" || row.status === "in_use").map((row) => row.orderId))];
      if (ids.length) {
        const orders = await client.query("SELECT payload FROM tracked_orders WHERE uniqid = ANY($1::text[])", [ids]);
        orders.rows.forEach(({ payload }) => syncRotatingOrder(rows, payload));
        const found = new Set(orders.rows.map(({ payload }) => payload.uniqid));
        for (const row of rows) {
          if (row.status === "reserved" && !found.has(row.orderId) && Date.parse(row.reservedAt) < Date.now() - 10 * 60_000) row.status = "review";
        }
      }
      return publicRows(rows, includeTokens);
    }),
    saveLegacyStock: (stock) => mutate(async (rows, client) => {
      const ids = new Set([...stock.oneMonth, ...stock.threeMonth].map(fingerprint));
      if (rows.some((row) => ids.has(row.fingerprint))) fail("Rotating accounts must be managed in the Rotating stock section.");
      const raw = await readLegacyStock(client, true);
      await writeLegacyStock(client, stock, raw.tokenChecks);
      return stock;
    }),
    shuffleLegacyStock: (duration, tokens) => mutate(async (_rows, client) => {
      // Read only after taking the same transaction lock as stock saves/moves.
      // Never write a browser snapshot that could restore already removed tokens.
      const raw = await readLegacyStock(client, true);
      const resultStock = shuffleSelectedBoostStock({ oneMonth: raw.oneMonth ?? [], threeMonth: raw.threeMonth ?? [] }, duration, tokens);
      await writeLegacyStock(client, resultStock.stock, raw.tokenChecks);
      return resultStock;
    }),
    hasTokens: (tokens) => mutate((rows) => {
      const ids = new Set(tokens.map(fingerprint));
      return rows.some((row) => ids.has(row.fingerprint));
    }),
    moveFromStock: (count, duration = 3) => mutate(async (rows, client) => {
      if (duration !== 1 && duration !== 3) throw Object.assign(new Error("Choose 1 month or 3 month source stock."), { statusCode: 400 });
      if (!Number.isSafeInteger(count) || count < 1 || count > 1000) fail("Choose between 1 and 1000 accounts to move.");
      const raw = await readLegacyStock(client, true);
      const stock = { oneMonth: raw.oneMonth ?? [], threeMonth: raw.threeMonth ?? [] };
      const existing = new Set(rows.map((row) => row.fingerprint));
      const source = duration === 1 ? "oneMonth" : "threeMonth";
      const other = new Set(stock[duration === 1 ? "threeMonth" : "oneMonth"].map(fingerprint));
      const unique = new Map();
      for (const token of stock[source]) {
        const id = fingerprint(token), previous = unique.get(id);
        if (!previous || token.split(":").length >= previous.split(":").length) unique.set(id, token);
      }
      const selected = [...unique.entries()].filter(([id]) => !existing.has(id) && !other.has(id)).slice(0, count);
      if (selected.length !== count) fail(`Only ${selected.length} accounts can be moved from ${duration} month stock.`);
      const now = Date.now();
      const moved = new Set(selected.map(([id]) => id));
      for (const [id, token] of selected) {
        rows.push({ id: crypto.randomUUID(), fingerprint: id, token, subscriptionMonths: duration, subscriptionStartedAt: new Date(now).toISOString(), expiresAt: new Date(now + getRotatingSubscriptionDays({ subscriptionMonths: duration }) * ROTATING_DAY_MS).toISOString(), status: "available", history: [], createdAt: new Date(now).toISOString() });
      }
      stock[source] = stock[source].filter((token) => !moved.has(fingerprint(token)));
      await writeLegacyStock(client, stock, raw.tokenChecks);
      return { accounts: publicRows(rows), stock: { oneMonth: stock.oneMonth.length, threeMonth: stock.threeMonth.length } };
    }),
    reserve: (count, order, offset = 0) => mutate(async (rows, client) => (await reserveRows(rows, count, order, offset)).tokens),
    reserveForDelivery: (count, order, offset = 0) => mutate((rows, client) => reserveRows(rows, count, order, offset)),
    sync: (order) => mutate((rows) => syncRotatingOrder(rows, order)),
    abortUnsubmitted: (orderId, tokens) => mutate((rows) => {
      const ids = tokens ? new Set(tokens.map(fingerprint)) : null;
      for (const row of rows) {
        if (row.orderId === orderId && row.status === "reserved" && (!ids || ids.has(row.fingerprint))) {
          Object.assign(row, { status: "available", orderId: null, orderIndex: null, serverName: null, serverId: null, reservedAt: null, rotatingDurationDays: null });
        }
      }
    }),
    canSubmit: (orderId, token) => mutate((rows) => {
      const row = rows.find((item) => item.orderId === orderId && item.fingerprint === fingerprint(token));
      if (!row || row.status !== "reserved") return false;
      if (!(Date.parse(row.expiresAt) >= Date.now() + getRotatingDurationDays(row) * ROTATING_DAY_MS)) {
        row.status = "review";
        return false;
      }
      return true;
    }),
    retryFailed: (order, token, orderIndex) => mutate((rows) => {
      const row = rows.find(item => item.orderId === order.uniqid && item.orderIndex === orderIndex && item.fingerprint === fingerprint(token));
      if (!row || !["reserved", "review"].includes(row.status) || row.startedAt || row.customerEndsAt) {
        fail("This Rotating account is no longer assigned to this failed delivery.");
      }
      if (!(Date.parse(row.expiresAt) >= Date.now() + getRotatingDurationDays(row) * ROTATING_DAY_MS)) {
        fail("This Rotating account has insufficient subscription time for another delivery attempt.");
      }
      row.status = "reserved";
    }),
    release: (orderId, tokens) => mutate((rows) => {
      const ids = new Set(tokens.map(fingerprint));
      let count = 0;
      for (const row of rows) {
        if (row.orderId === orderId && ids.has(row.fingerprint) && row.status === "reserved") {
          // A cancelled request is not a completed customer period.
          row.status = "review";
          count++;
        }
      }
      return count;
    })
  };
}
