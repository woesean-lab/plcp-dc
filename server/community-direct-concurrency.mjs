import { parseDirectJoinConcurrency } from "../shared/community-direct-concurrency.mjs";

export function createDirectConcurrencyHandler({ pool, sanitize = value => value }) {
  return async (req, res, next) => {
    const id = String(req.params.uniqid || "").trim();
    const workers = parseDirectJoinConcurrency(req.body?.directJoinConcurrency);
    if (!id || id.length > 160 || req.body?.directJoinConcurrency === undefined || workers === null) return res.status(400).json({ message: "Choose from 1 to 5 join threads." });
    let client;
    try {
      client = await pool.connect();
      await client.query("BEGIN");
      const order = (await client.query("SELECT payload FROM tracked_orders WHERE uniqid=$1 FOR UPDATE", [id])).rows[0]?.payload;
      if (!order || order.provider !== "community") {
        await client.query("ROLLBACK"); return res.status(404).json({ message: "Members order could not be found." });
      }
      if (order.joinMethod !== "directly" || !["NEW", "PROCESS", "WAITING", "RECOVERING", "PAUSED", "INVITES PAUSED"].includes(String(order.status).toUpperCase())) {
        await client.query("ROLLBACK"); return res.status(409).json({ message: "Join threads are available only for active Directly deliveries." });
      }
      const updated = (await client.query(`UPDATE tracked_orders SET payload=jsonb_set(payload,'{directJoinConcurrency}',to_jsonb($2::int)), updated_at=NOW()
        WHERE uniqid=$1 RETURNING payload`, [id, workers])).rows[0].payload;
      await client.query("COMMIT");
      return res.set("Cache-Control", "no-store").json(sanitize(updated));
    } catch (error) { await client?.query("ROLLBACK").catch(() => {}); next(error); }
    finally { client?.release(); }
  };
}
