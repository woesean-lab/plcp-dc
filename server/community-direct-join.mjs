import { extractSalta7AccountToken } from "./salta7.mjs";

// Submission intent is committed before contacting either provider. A lost reply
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
  delivery_provider TEXT NOT NULL DEFAULT 'salta7',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (order_id, guild_id, discord_user_id, attempt)
);
ALTER TABLE community_direct_join_tasks ADD COLUMN IF NOT EXISTS delivery_provider TEXT NOT NULL DEFAULT 'salta7';`;

const attemptOf = result => `${Number(result?.replacementAttempt) || 0}:${Number(result?.retryAttempt) || 0}`;
const deferred = (message, fields = {}) => Object.assign(new Error(message), { discordDirectJoin: true, directJoinDeferred: true, ...fields });
const isMissingInvite = result => !result?.success && !result?.taskPending && !result?.transportUncertain && result?.status !== "queued"
  && ["invalid_invite", "invite_expired"].includes(result?.providerStatus);
const missingInvite = () => deferred("Discord invite could not be found.", {
  code: "discord_invite_not_found", directJoinWaitingCode: "discord_invite_not_found"
});

export function createCommunityDirectJoin({ pool, client, decrypt, dcordClient, loadDcordProxy }) {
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
      || current.order?.joinMethod !== "directly" || current.order?.status !== "PROCESS"
      || !["queued", "joining", "replacing"].includes(current.result?.state)) {
      throw deferred("Delivery is no longer active for this member.");
    }
    const attempt = attemptOf(current.result);
    const provider = current.order.directJoinProvider === "dcord" ? "dcord" : "salta7";
    const label = provider === "dcord" ? "Dcord" : "Salta7";
    const key = [orderId, guildId, String(member.discord_user_id), attempt];
    const where = "order_id=$1 AND guild_id=$2 AND discord_user_id=$3 AND attempt=$4";
    // The removed transport's history is read-only. Never submit a provider task
    // over an unconfirmed old invite or replay a delivery completed before restart.
    const legacyTable = await pool.query("SELECT to_regclass('community_pulcip_join_tasks') AS legacy_table");
    if (legacyTable.rows[0]?.legacy_table) {
      const previous = (await pool.query(`SELECT state, result FROM community_pulcip_join_tasks
        WHERE order_id=$1 AND guild_id=$2 AND discord_user_id=$3 AND (state='submitted' OR attempt=$4)
        ORDER BY CASE WHEN state='submitted' THEN 0 ELSE 1 END, updated_at DESC LIMIT 1`, key)).rows[0];
      if (previous?.state === "submitted") throw deferred(`An earlier Pulcip join is unconfirmed. Verify this member's server membership before submitting it to ${label}.`, { directJoinWaitingCode: "legacy_join_unconfirmed" });
      if (previous?.state === "completed") {
        if (typeof previous.result?.alreadyMember !== "boolean" || typeof previous.result?.pendingScreening !== "boolean") throw deferred(`An earlier delivery result could not be verified. Review this member before submitting it to ${label}.`, { directJoinWaitingCode: "legacy_join_unconfirmed" });
        return { alreadyMember: previous.result.alreadyMember, pendingScreening: previous.result.pendingScreening };
      }
    }
    const claim = await pool.query(
      `INSERT INTO community_direct_join_tasks (order_id,guild_id,discord_user_id,attempt,state,delivery_provider)
       VALUES ($1,$2,$3,$4,'submitting',$5) ON CONFLICT DO NOTHING RETURNING *`, [...key, provider]);
    let task = claim.rows[0];
    let claimed = Boolean(task);
    if (!task) {
      task = (await pool.query(`SELECT * FROM community_direct_join_tasks WHERE ${where}`, key)).rows[0];
      if (task && task.delivery_provider !== provider) throw deferred("This member already has a task with a different delivery service. Review the saved task before continuing.", { directJoinWaitingCode: "direct_join_provider_mismatch" });
      if (task?.state === "ready") {
        if (isMissingInvite(task.result) && task.result.rejectedInvite === invite) throw missingInvite();
        task = (await pool.query(`UPDATE community_direct_join_tasks SET state='submitting', job_id=NULL, result=NULL, updated_at=NOW()
          WHERE ${where} AND state='ready' RETURNING *`, key)).rows[0];
        claimed = Boolean(task);
      }
    }
    if (task && task.delivery_provider !== provider) throw deferred("This member already has a task with a different delivery service. Review the saved task before continuing.", { directJoinWaitingCode: "direct_join_provider_mismatch" });
    let result = task?.result;
    if (task?.state !== "completed") {
      if (!claimed && !task?.job_id) throw deferred(`${label} submission was not confirmed. Review the task before resuming; this account will not be submitted twice.`);
      const token = member?.encrypted_account_token ? extractSalta7AccountToken(decrypt(member.encrypted_account_token)) : "";
      if (!token) {
        // No request was made; keep a known account error separate from uncertainty.
        if (claimed) await pool.query(`DELETE FROM community_direct_join_tasks WHERE ${where} AND job_id IS NULL`, key);
        throw Object.assign(new Error("This stock account has no valid saved user token for Directly."), { accountTokenInvalid: true });
      }
      let proxy;
      if (provider === "dcord" && !task?.job_id) {
        try {
          proxy = await loadDcordProxy(member, token);
          if (!String(proxy ?? "").trim()) throw new Error("Dcord Join requires an assigned Onliner proxy.");
        }
        catch (error) {
          if (claimed) await pool.query(`DELETE FROM community_direct_join_tasks WHERE ${where} AND job_id IS NULL`, key);
          throw error;
        }
      }
      result = await (provider === "dcord" ? dcordClient : client).run(token, invite, {
        boost: false,
        ...(proxy ? { proxy } : {}),
        existingTaskId: task?.job_id || undefined,
        onTaskCreated: async jobId => {
          const saved = await pool.query(`UPDATE community_direct_join_tasks SET job_id=$5, state='running', updated_at=NOW()
            WHERE ${where} AND (job_id IS NULL OR job_id=$5) RETURNING job_id`, [...key, jobId]);
          if (!saved.rowCount) throw new Error(`Could not save the accepted ${label} task.`);
        },
        shouldCancel: async () => {
          const latest = await context(orderId, member);
          return latest.order?.status !== "PROCESS" || latest.order?.serverId !== guildId || latest.order?.joinMethod !== "directly"
            || (latest.order.directJoinProvider === "dcord" ? "dcord" : "salta7") !== provider
            || !["queued", "joining", "replacing"].includes(latest.result?.state)
            || attemptOf(latest.result) !== attempt;
        }
      });
      // Save only the client's sanitized facts, never provider item lines or tokens.
      result = Object.fromEntries(["success", "joinStatus", "alreadyMember", "providerStatus", "boostMessage", "dcordTaskId",
        "taskPending", "transportUncertain", "providerBlocked", "serverBlocked", "httpStatus", "status"]
        .filter(field => result?.[field] !== undefined).map(field => [field, result[field]]));
      const pending = result.taskPending || result.transportUncertain;
      const rejectedInvite = isMissingInvite(result);
      if (rejectedInvite) result.rejectedInvite = invite;
      const ready = rejectedInvite || (!pending && (result.serverBlocked || (!result.dcordTaskId && (result.providerBlocked || result.status === "queued"))));
      await pool.query(`UPDATE community_direct_join_tasks SET state=$5, result=$6::jsonb, job_id=COALESCE(job_id,$7), updated_at=NOW() WHERE ${where}`,
        [...key, pending ? "running" : ready ? "ready" : "completed", JSON.stringify(result), result.dcordTaskId || null]);
    }
    if (isMissingInvite(result)) throw missingInvite();
    if (result?.taskPending || result?.transportUncertain || result?.providerBlocked || result?.status === "queued" || result?.serverBlocked) {
      throw deferred(result.boostMessage || `Waiting for the saved ${label} Join task.`, { directJoinWaitingCode: result.serverBlocked ? `${provider}_join_server_blocked` : `${provider}_join_pending` });
    }
    if (result?.success && result.joinStatus === "joined") return { alreadyMember: result.alreadyMember === true, pendingScreening: false };
    throw Object.assign(new Error(result?.boostMessage || `${label} could not join this account to the server.`), {
      discordDirectJoin: true, accountTokenInvalid: result?.providerStatus === "invalid"
    });
  };
}
