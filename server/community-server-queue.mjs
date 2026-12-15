import { canRecoverBotOrderFromStoredGuild, COMMUNITY_INVITE_CHECK_RATE_LIMITED_CODE, COMMUNITY_SERVER_QUEUE_CODE, COMMUNITY_SERVER_QUEUE_MESSAGE } from "../shared/community-server-queue.mjs";

const pending = ["PROCESS", "RECOVERING", "WAITING", "PAUSED", "INVITES PAUSED"];
export const communityBotAccessWaitingCodes = ["discord_missing", "discord_403", "discord_404"];
const recoverableWaitingCodes = ["server_queue_ready", "server_restart_resume", "manual_error_resume", "discord_unknown", "discord_408", "discord_429", COMMUNITY_INVITE_CHECK_RATE_LIMITED_CODE];
const missingInviteCode = "discord_invite_not_found";
const missingInviteStatuses = ["PAUSED", "WAITING", "RECOVERING"];
const liveOrderWorker = "EXISTS (SELECT 1 FROM community_order_worker_leases w WHERE w.order_id = o.uniqid AND w.expires_at > NOW())";

function holdsQueuePosition(order, workerLive = false) {
  const status = String(order?.status).toUpperCase();
  return pending.includes(status) && (workerLive || !missingInviteStatuses.includes(status) || order.waitingCode !== missingInviteCode);
}

export const COMMUNITY_SERVER_QUEUE_SQL = `
  CREATE TABLE IF NOT EXISTS community_server_delivery_leases (
    server_id TEXT PRIMARY KEY, order_id TEXT NOT NULL, owner_token TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL
  );
  CREATE INDEX IF NOT EXISTS community_server_order_queue_idx
    ON tracked_orders ((payload->>'serverId'), created_at, uniqid)
    WHERE payload->>'provider' = 'community'
      AND UPPER(payload->>'status') IN ('PROCESS', 'RECOVERING', 'WAITING', 'PAUSED', 'INVITES PAUSED');
  CREATE INDEX IF NOT EXISTS community_waiting_bot_orders_idx
    ON tracked_orders ((payload->>'botApplicationId'), created_at, uniqid)
    WHERE payload->>'provider' = 'community' AND payload->>'status' = 'WAITING';
`;

export function createCommunityServerQueue({ pool, leaseSeconds = 60 }) {
  async function enter(orderId, ownerToken = null, existingClient = null, queueIfBusy = false, transactionOpen = false) {
    const client = existingClient ?? await pool.connect();
    const commit = () => transactionOpen ? Promise.resolve() : client.query("COMMIT");
    try {
      if (!transactionOpen) await client.query("BEGIN");
      const initial = (await client.query("SELECT payload FROM tracked_orders WHERE uniqid = $1", [orderId])).rows[0]?.payload;
      const serverId = String(initial?.serverId ?? "").trim();
      if (!initial || initial.provider !== "community" || !holdsQueuePosition(initial)) {
        await commit(); return { order: initial, claimed: false, serverId };
      }
      if (!/^\d{16,22}$/.test(serverId)) throw Object.assign(new Error("Resolve the Discord server before starting member delivery."), { statusCode: 409 });
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`community-server-queue:${serverId}`]);
      const order = (await client.query("SELECT payload FROM tracked_orders WHERE uniqid = $1 FOR UPDATE", [orderId])).rows[0]?.payload;
      if (!order || order.serverId !== initial.serverId || !holdsQueuePosition(order)) {
        await commit(); return { order, claimed: false, serverId };
      }
      const lease = (await client.query(`SELECT l.*, l.expires_at > NOW() AS live, ${liveOrderWorker} AS worker_live, o.payload AS holder
        FROM community_server_delivery_leases l LEFT JOIN tracked_orders o ON o.uniqid = l.order_id
        WHERE l.server_id = $1 FOR UPDATE OF l`, [serverId])).rows[0];
      // An expired worker's unfinished order keeps its place while recovery starts.
      // A live worker keeps the server until cleanup finishes, even after cancellation.
      let head = lease && (lease.live || (lease.holder?.serverId === serverId && holdsQueuePosition(lease.holder, lease.worker_live))) ? lease.order_id : null;
      if (!head) {
        head = (await client.query(`SELECT o.uniqid FROM tracked_orders o
          WHERE o.payload->>'provider' = 'community' AND o.payload->>'serverId' = $1
            AND UPPER(o.payload->>'status') = ANY($2::text[])
            AND (UPPER(o.payload->>'status') <> ALL($4::text[]) OR o.payload->>'waitingCode' IS DISTINCT FROM $3 OR ${liveOrderWorker})
          ORDER BY ${liveOrderWorker} DESC, o.created_at ASC, o.uniqid ASC LIMIT 1`, [serverId, pending, missingInviteCode, missingInviteStatuses])).rows[0]?.uniqid;
      }
      let next = order;
      if (head && (head !== orderId || (queueIfBusy && lease?.live)) && ["PROCESS", "RECOVERING", "WAITING"].includes(String(order.status).toUpperCase())) {
        const clearInviteBackoff = order.waitingCode === COMMUNITY_INVITE_CHECK_RATE_LIMITED_CODE && canRecoverBotOrderFromStoredGuild(order);
        next = {
          ...order,
          status: "WAITING",
          waitingCode: COMMUNITY_SERVER_QUEUE_CODE,
          details: COMMUNITY_SERVER_QUEUE_MESSAGE,
          activeDelay: null,
          nextMemberAt: null,
          ...(clearInviteBackoff ? { recoveryRetryAt: null } : {})
        };
      } else if (head === orderId && !lease?.live && order.waitingCode === COMMUNITY_SERVER_QUEUE_CODE && String(order.status).toUpperCase() === "WAITING") {
        next = { ...order, status: "RECOVERING", waitingCode: "server_queue_ready", details: "The previous member order has finished. Preparing delivery." };
      }
      // Publish only the actual queue head on this server. A terminal or moved
      // lease holder can still block cleanup, but must not become a monitor link.
      const linkableHead = head && head !== orderId && (head !== lease?.order_id
        || (lease.holder?.provider === "community" && lease.holder.serverId === serverId
          && pending.includes(String(lease.holder.status).toUpperCase())));
      const queuedBehindOrderId = next.status === "WAITING" && next.waitingCode === COMMUNITY_SERVER_QUEUE_CODE && linkableHead ? head : null;
      if ((next.queuedBehindOrderId ?? null) !== queuedBehindOrderId) next = { ...next, queuedBehindOrderId };
      if (next !== order) {
        await client.query("UPDATE tracked_orders SET payload = $2::jsonb, updated_at = NOW() WHERE uniqid = $1", [orderId, JSON.stringify(next)]);
      }
      let claimed = false;
      if (ownerToken && head === orderId && String(next.status).toUpperCase() === "PROCESS" && !lease?.live) {
        await client.query(`INSERT INTO community_server_delivery_leases (server_id, order_id, owner_token, expires_at)
          VALUES ($1, $2, $3, NOW() + ($4 * INTERVAL '1 second'))
          ON CONFLICT (server_id) DO UPDATE SET order_id = EXCLUDED.order_id, owner_token = EXCLUDED.owner_token, expires_at = EXCLUDED.expires_at`,
        [serverId, orderId, ownerToken, leaseSeconds]);
        claimed = true;
      }
      await commit();
      return { order: next, serverId, claimed };
    } catch (error) { if (!transactionOpen) await client.query("ROLLBACK").catch(() => {}); throw error; }
    finally { if (!existingClient) client.release(); }
  }
  return {
    prepare: async (order, client = null, transactionOpen = false) => !order || order.provider !== "community" ? order : (await enter(order.uniqid, null, client, false, transactionOpen)).order ?? order,
    async waitingForBot() {
      const result = await pool.query(`SELECT payload FROM tracked_orders WHERE payload->>'provider' = 'community'
        AND payload->>'status' = 'WAITING' AND payload->>'waitingCode' = ANY($1::text[])
        AND payload->>'botApplicationId' ~ '^[0-9]{17,20}$' AND payload->>'serverId' ~ '^[0-9]{17,20}$'
        AND LOWER(BTRIM(COALESCE(payload->>'joinMethod', ''))) <> 'directly'
        AND CASE WHEN jsonb_typeof(payload->'recoveryRetryAt') = 'number'
          THEN (payload->>'recoveryRetryAt')::numeric <= EXTRACT(EPOCH FROM NOW()) * 1000 ELSE TRUE END
        ORDER BY payload->>'botApplicationId', created_at, uniqid`, [communityBotAccessWaitingCodes]);
      return result.rows.map(row => row.payload);
    },
    acquire: (orderId, ownerToken, queueIfBusy = false) => enter(orderId, ownerToken, null, queueIfBusy),
    async renew(serverId, orderId, ownerToken) {
      const result = await pool.query(`UPDATE community_server_delivery_leases
        SET expires_at = NOW() + ($4 * INTERVAL '1 second')
        WHERE server_id = $1 AND order_id = $2 AND owner_token = $3 AND expires_at > NOW() RETURNING server_id`,
      [serverId, orderId, ownerToken, leaseSeconds]);
      return result.rowCount > 0;
    },
    async owns(serverId, orderId, ownerToken) {
      const result = await pool.query(`SELECT 1 FROM community_server_delivery_leases g
        JOIN community_order_worker_leases w ON w.order_id = g.order_id AND w.owner_token = g.owner_token
        JOIN tracked_orders o ON o.uniqid = g.order_id
        WHERE g.server_id = $1 AND g.order_id = $2 AND g.owner_token = $3
          AND g.expires_at > NOW() AND w.expires_at > NOW() AND UPPER(o.payload->>'status') = 'PROCESS'`,
      [serverId, orderId, ownerToken]);
      return result.rowCount > 0;
    },
    async release(serverId, orderId, ownerToken) {
      // Keep an unfinished head's place through pause/restart once its worker stops.
      // An order that needs a replacement invite yields the server after worker cleanup.
      await pool.query("UPDATE community_server_delivery_leases SET expires_at = NOW() WHERE server_id = $1 AND order_id = $2 AND owner_token = $3", [serverId, orderId, ownerToken]);
      await pool.query(`DELETE FROM community_server_delivery_leases l
        WHERE l.server_id = $1 AND l.order_id = $2 AND l.owner_token = $3
          AND NOT EXISTS (SELECT 1 FROM tracked_orders o WHERE o.uniqid = l.order_id
            AND o.payload->>'serverId' = l.server_id AND UPPER(o.payload->>'status') = ANY($4::text[])
            AND (UPPER(o.payload->>'status') <> ALL($6::text[]) OR o.payload->>'waitingCode' IS DISTINCT FROM $5 OR ${liveOrderWorker}))`,
      [serverId, orderId, ownerToken, pending, missingInviteCode, missingInviteStatuses]);
    },
    async waiting() {
      // Pick the queue head before checking its deadline so a recovering head can retain its slot during backoff.
      const result = await pool.query(`SELECT queued.payload FROM (
        SELECT DISTINCT ON (o.payload->>'serverId') o.payload FROM tracked_orders o
        LEFT JOIN community_server_delivery_leases l ON l.server_id = o.payload->>'serverId' AND l.order_id = o.uniqid
        WHERE o.payload->>'provider' = 'community' AND (
          (o.payload->>'status' = 'WAITING' AND o.payload->>'waitingCode' IN ($1, 'invite_replaced'))
          OR (o.payload->>'status' = 'RECOVERING' AND
            (o.payload->>'waitingCode' = ANY($2::text[]) OR o.payload->>'waitingCode' ~ '^discord_5[0-9]{2}$')))
        ORDER BY o.payload->>'serverId', (l.order_id IS NOT NULL) DESC, o.created_at ASC, o.uniqid ASC
      ) queued
      WHERE (queued.payload->>'status' = 'RECOVERING'
        AND queued.payload->>'waitingCode' = $3
        AND queued.payload->>'joinMethod' IN ('create_invite', 'experimental_join')
        AND BTRIM(queued.payload->>'serverId') ~ '^[0-9]{17,20}$')
      OR CASE WHEN jsonb_typeof(queued.payload->'recoveryRetryAt') = 'number'
        THEN (queued.payload->>'recoveryRetryAt')::numeric <= EXTRACT(EPOCH FROM NOW()) * 1000
        ELSE TRUE END
      ORDER BY queued.payload->>'serverId'`, [COMMUNITY_SERVER_QUEUE_CODE, recoverableWaitingCodes, COMMUNITY_INVITE_CHECK_RATE_LIMITED_CODE]);
      return result.rows.map(row => row.payload);
    }
  };
}
