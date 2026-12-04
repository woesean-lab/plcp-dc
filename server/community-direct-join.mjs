import { extractSalta7AccountToken } from "./salta7.mjs";
import { communityDirectProvider } from "../shared/community-direct-providers.mjs";

// Submission intent is committed before contacting Salta. A crash or lost reply
// must not turn an accepted, paid task into a second POST on delivery resume.
export const COMMUNITY_DIRECT_JOIN_STORAGE_SQL = `
CREATE TABLE IF NOT EXISTS community_direct_join_tasks (
  order_id TEXT NOT NULL,
  guild_id TEXT NOT NULL,
  discord_user_id TEXT NOT NULL,
  attempt TEXT NOT NULL,
  state TEXT NOT NULL,
  job_id TEXT,
  result JSONB,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (order_id, guild_id, discord_user_id, attempt)
);`;

const attemptOf = result => `${Number(result?.replacementAttempt) || 0}:${Number(result?.retryAttempt) || 0}`;
const deferred = (message, fields = {}) => Object.assign(new Error(message), { discordDirectJoin: true, directJoinDeferred: true, ...fields });

export function createCommunityDirectJoin({ pool, client, decrypt }) {
  async function context(orderId, member) {
    const tracked = await pool.query("SELECT payload FROM tracked_orders WHERE uniqid = $1", [orderId]);
    const order = tracked.rows[0]?.payload;
    const result = order?.communityResults?.find(item => String(item.discordUserId) === String(member.discord_user_id));
    return { order, result };
  }

  return async function join({ orderId, guildId, invite, member }) {
    if (!orderId || !guildId) throw deferred("Directly requires a saved order and server.");
    const current = await context(orderId, member);
    if (current.order?.provider !== "community" || current.order?.serverId !== guildId
      || current.order?.joinMethod !== "directly" || communityDirectProvider(current.order) !== "salta7" || current.order?.status !== "PROCESS"
      || !["queued", "joining", "replacing"].includes(current.result?.state)) {
      throw deferred("Delivery is no longer active for this member.");
    }
    const attempt = attemptOf(current.result);
    const key = [orderId, guildId, String(member.discord_user_id), attempt];
    const where = "order_id=$1 AND guild_id=$2 AND discord_user_id=$3 AND attempt=$4";
    const claim = await pool.query(
      `INSERT INTO community_direct_join_tasks (order_id,guild_id,discord_user_id,attempt,state)
       VALUES ($1,$2,$3,$4,'submitting') ON CONFLICT DO NOTHING RETURNING *`, key);
    let task = claim.rows[0];
    let claimed = Boolean(task);
    if (!task) {
      task = (await pool.query(`SELECT * FROM community_direct_join_tasks WHERE ${where}`, key)).rows[0];
      if (task?.state === "ready") {
        task = (await pool.query(`UPDATE community_direct_join_tasks SET state='submitting', job_id=NULL, result=NULL, updated_at=NOW()
          WHERE ${where} AND state='ready' RETURNING *`, key)).rows[0];
        claimed = Boolean(task);
      }
    }
    let result = task?.result;
    if (task?.state !== "completed") {
      if (!claimed && !task?.job_id) throw deferred("Salta7 submission was not confirmed. Review the task before resuming; this account will not be submitted twice.");
      const token = member?.encrypted_account_token ? extractSalta7AccountToken(decrypt(member.encrypted_account_token)) : "";
      if (!token) {
        // No request was made; keep a known account error separate from uncertainty.
        if (claimed) await pool.query(`DELETE FROM community_direct_join_tasks WHERE ${where} AND job_id IS NULL`, key);
        throw Object.assign(new Error("This stock account has no valid saved user token for Directly."), { accountTokenInvalid: true });
      }
      result = await client.run(token, invite, {
        boost: false,
        existingTaskId: task?.job_id || undefined,
        onTaskCreated: async jobId => {
          const saved = await pool.query(`UPDATE community_direct_join_tasks SET job_id=$5, state='running', updated_at=NOW()
            WHERE ${where} AND (job_id IS NULL OR job_id=$5) RETURNING job_id`, [...key, jobId]);
          if (!saved.rowCount) throw new Error("Could not save the accepted Salta7 task.");
        },
        shouldCancel: async () => {
          const latest = await context(orderId, member);
          return latest.order?.status !== "PROCESS" || latest.order?.serverId !== guildId || latest.order?.joinMethod !== "directly" || communityDirectProvider(latest.order) !== "salta7"
            || !["queued", "joining", "replacing"].includes(latest.result?.state)
            || attemptOf(latest.result) !== attempt;
        }
      });
      // Save only the client's sanitized facts, never provider item lines or tokens.
      result = Object.fromEntries(["success", "joinStatus", "alreadyMember", "providerStatus", "boostMessage", "dcordTaskId",
        "taskPending", "transportUncertain", "providerBlocked", "serverBlocked", "httpStatus", "status"]
        .filter(field => result?.[field] !== undefined).map(field => [field, result[field]]));
      const pending = result.taskPending || result.transportUncertain;
      const ready = !pending && (result.serverBlocked || (!result.dcordTaskId && (result.providerBlocked || result.status === "queued")));
      await pool.query(`UPDATE community_direct_join_tasks SET state=$5, result=$6::jsonb, job_id=COALESCE(job_id,$7), updated_at=NOW() WHERE ${where}`,
        [...key, pending ? "running" : ready ? "ready" : "completed", JSON.stringify(result), result.dcordTaskId || null]);
    }
    if (result?.taskPending || result?.transportUncertain || result?.providerBlocked || result?.status === "queued" || result?.serverBlocked) {
      throw deferred(result.boostMessage || "Waiting for the saved Salta7 Join task.", { directJoinWaitingCode: result.serverBlocked ? "salta7_join_server_blocked" : "salta7_join_pending" });
    }
    if (result?.success && result.joinStatus === "joined") return { alreadyMember: result.alreadyMember === true, pendingScreening: false };
    throw Object.assign(new Error(result?.boostMessage || "Salta7 could not join this account to the server."), {
      discordDirectJoin: true, accountTokenInvalid: result?.providerStatus === "invalid"
    });
  };
}
