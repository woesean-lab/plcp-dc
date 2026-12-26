import crypto from "node:crypto";
import { isSettledZeroBoostResult } from "../shared/boost-token-retry.mjs";
import { ROTATING_DAY_MS, ROTATING_MIN_DAYS, ROTATING_BUFFER_DAYS } from "../shared/rotating-duration.mjs";
import { extractBoostStockToken, invalidBoostStockTokenMessage, maskBoostStockToken } from "./salta7.mjs";

const active = check => ["submitting", "running"].includes(check?.status);
const conflict = message => { throw Object.assign(new Error(message), { statusCode: 409 }); };

export function publicTokenCheck({ jobId, requestId, polledAt, ...result }) {
  return result;
}

// Claims and results are persisted under the inventory lock. Network work never holds it.
export function createRotatingTokenChecker({ stock, client, now = Date.now }) {
  return createStockTokenChecker({ stock, client, now, onValid: async (validated, rows, connection) => {
    const candidates = validated.filter(row => ["review", "reserved"].includes(row.status) && !row.startedAt && !row.customerEndsAt);
    if (!candidates.length) return;
    const ids = [...new Set(candidates.map(row => row.orderId).filter(Boolean))];
    const tracked = ids.length ? await connection.query("SELECT payload FROM tracked_orders WHERE uniqid = ANY($1::text[])", [ids]) : { rows: [] };
    const orders = new Map(tracked.rows.map(({ payload }) => [payload.uniqid, payload]));
    for (const row of candidates) {
      const order = orders.get(row.orderId);
      const replaced = row.status === "review" && rows.some(other => other.id !== row.id && other.orderId === row.orderId && other.orderIndex === row.orderIndex && ["reserved", "in_use"].includes(other.status));
      const unassigned = row.status === "review" && !row.orderId;
      if (!replaced && !unassigned && (!order || ["NEW", "PROCESS", "WAITING", "RECOVERING"].includes(String(order.status).toUpperCase()) || !isSettledZeroBoostResult(order.dcordResults?.[row.orderIndex]))) continue;
      const available = !row.expiresAt || Date.parse(row.expiresAt) >= now() + (ROTATING_MIN_DAYS + ROTATING_BUFFER_DAYS) * ROTATING_DAY_MS;
      Object.assign(row, { status: available ? "available" : "expired", orderId: null, orderIndex: null, serverName: null, serverId: null, reservedAt: null, startedAt: null, customerEndsAt: null, rotatingDurationDays: null });
    }
  } });
}

export function createStockTokenChecker({ stock, client, now = Date.now, onValid }) {
  async function update(claims, value) {
    const byId = new Map(claims.map((claim, index) => [claim.id, { claim, index }]));
    return stock.withAccounts(async (rows, connection) => {
      const validated = [];
      for (const row of rows) {
        const match = byId.get(row.id);
        if (!match || row.tokenCheck?.requestId !== match.claim.requestId) continue;
        const result = typeof value === "function" ? value(match.index) : value;
        Object.assign(row.tokenCheck, result);
        if (result.status === "valid") validated.push(row);
      }
      if (validated.length) await onValid?.(validated, rows, connection);
    });
  }
  async function startChecks(ids, single = false) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 5000 || ids.some(id => typeof id !== "string" || !id.trim() || id.length > 128)) {
      throw Object.assign(new Error("Select between 1 and 5000 accounts to check."), { statusCode: 400 });
    }
    const unique = [...new Set(ids)];
    const { claims, rejected } = await stock.withAccounts(rows => {
      const byId = new Map(rows.map(row => [row.id, row]));
      if (unique.some(id => !byId.has(id))) throw Object.assign(new Error("A selected account could not be found. Refresh the stock list."), { statusCode: 404 });
      const claims = [];
      let rejected = 0;
      for (const id of unique) {
        const row = byId.get(id); const previous = row.tokenCheck;
        if ((active(previous) || previous?.status === "unknown") && (previous.jobId || now() - Date.parse(previous.startedAt) < 10 * 60_000)) {
          if (single) conflict("This token check is already pending. Refresh its result before checking again.");
          continue;
        }
        const token = extractBoostStockToken(row.token);
        if (!token) {
          row.tokenCheck = { status: "error", message: invalidBoostStockTokenMessage, checkedAt: new Date(now()).toISOString() };
          rejected += 1;
          continue;
        }
        const requestId = crypto.randomUUID();
        row.tokenCheck = { status: "submitting", requestId, startedAt: new Date(now()).toISOString() };
        claims.push({ id, requestId, token });
      }
      return { claims, rejected };
    });
    const skipped = unique.length - claims.length - rejected;
    if (!claims.length) {
      if (rejected) throw Object.assign(new Error(invalidBoostStockTokenMessage), { statusCode: 400 });
      return { queued: false, submitted: 0, skipped };
    }
    let jobId;
    const recordAcceptedChecks = () => update(claims, index => ({
      jobId,
      status: "running",
      submittedTokenPreview: maskBoostStockToken(claims[index].token)
    }));
    try {
      jobId = claims.length === 1 ? await client.createTokenCheck(claims[0].token) : await client.createTokenChecks(claims.map(claim => claim.token));
      await recordAcceptedChecks();
    } catch (error) {
      if (jobId) await recordAcceptedChecks();
      else {
        await update(claims, { status: error?.uncertain ? "unknown" : "error", message: error?.uncertain
          ? "Check submission was not confirmed. Wait 10 minutes before checking again."
          : "Salta7 could not start the check. Check the API connection or daily token limit." });
        throw Object.assign(new Error(error?.uncertain ? "Check submission was not confirmed. Wait before checking again." : error.message), { statusCode: error?.statusCode ?? 502, expose: true });
      }
    }
    return { queued: true, submitted: claims.length, skipped };
  }
  return {
    start: id => startChecks([id], true),
    startMany: ids => startChecks(ids),
    async refresh() {
      const jobs = await stock.withAccounts(rows => {
        const jobs = new Map();
        for (const row of rows) {
          const check = row.tokenCheck;
          if (!active(check)) continue;
          if (!check.jobId) {
            if (now() - Date.parse(check.startedAt) > 60_000) Object.assign(check, { status: "unknown", message: "Check submission was interrupted. Wait 10 minutes before checking again." });
            continue;
          }
          if ((!jobs.has(check.jobId) && jobs.size >= 10) || (check.polledAt != null && now() - check.polledAt < 5000)) continue;
          check.polledAt = now();
          if (!jobs.has(check.jobId)) jobs.set(check.jobId, []);
          jobs.get(check.jobId).push({ id: row.id, token: row.token, ...check });
        }
        return [...jobs.entries()];
      });
      await Promise.allSettled(jobs.map(async ([jobId, claims]) => {
        try {
          const results = claims.length === 1 ? [await client.getTokenCheck(jobId, claims[0].token)] : await client.getTokenChecks(jobId, claims.map(claim => claim.token));
          if (!Array.isArray(results) || results.length !== claims.length) throw new Error("Unexpected check results");
          await update(claims, index => ({ ...results[index], message: results[index].message ?? null,
            ...(results[index].status !== "running" ? { checkedAt: new Date(now()).toISOString() } : {}) }));
        } catch {
          await update(claims, { message: "Check result is temporarily unavailable. Refresh to retry." });
        }
      }));
    }
  };
}
