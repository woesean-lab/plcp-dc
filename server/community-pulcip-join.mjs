export const COMMUNITY_PULCIP_JOIN_STORAGE_SQL = `
CREATE TABLE IF NOT EXISTS community_pulcip_join_tasks (
  order_id TEXT NOT NULL, guild_id TEXT NOT NULL, discord_user_id TEXT NOT NULL, attempt TEXT NOT NULL,
  state TEXT NOT NULL, result JSONB, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (order_id, guild_id, discord_user_id, attempt)
);`;

const attemptOf = result => `${Number(result?.replacementAttempt) || 0}:${Number(result?.retryAttempt) || 0}`;
const deferred = message => Object.assign(new Error(message), {
  discordDirectJoin: true, directJoinDeferred: true, directJoinWaitingCode: "pulcip_join_pending"
});

// Pulcip sends only Discord requests through the account's own Onliner route.
// A durable intent precedes the invite POST. Recovery verifies membership using
// GET requests; a lost reply never causes a second invite submission.
export function createCommunityPulcipJoin({ pool, loadAccount, withGatewaySession, send, failureDetails }) {
  return async function join({ orderId, guildId, invite, member }) {
    const tracked = await pool.query("SELECT payload FROM tracked_orders WHERE uniqid=$1", [orderId]);
    const order = tracked.rows[0]?.payload;
    const entry = order?.communityResults?.find(item => String(item.discordUserId) === String(member.discord_user_id));
    const attempt = attemptOf(entry);
    const key = [orderId, guildId, String(member.discord_user_id), attempt];
    const where = "order_id=$1 AND guild_id=$2 AND discord_user_id=$3 AND attempt=$4";
    const active = current => current?.provider === "community" && current?.status === "PROCESS" && current?.serverId === guildId
      && current?.joinMethod === "directly" && current?.directJoinProvider === "pulcip"
      && current?.communityResults?.some(item => String(item.discordUserId) === key[2]
        && ["queued", "joining", "replacing"].includes(item.state) && attemptOf(item) === attempt);
    if (!active(order)) throw deferred("Pulcip delivery is no longer active for this member.");
    const read = async () => (await pool.query(`SELECT * FROM community_pulcip_join_tasks WHERE ${where}`, key)).rows[0];
    const save = async (state, result) => pool.query(`UPDATE community_pulcip_join_tasks SET state=$5, result=$6::jsonb, updated_at=NOW() WHERE ${where}`,
      [...key, state, JSON.stringify(result)]);
    const finish = task => {
      if (task?.state === "completed") return task.result;
      if (task?.state === "failed") throw Object.assign(new Error(task.result.message), { accountTokenInvalid: task.result.invalidToken === true });
      return null;
    };
    let task = await read();
    const completed = finish(task);
    if (completed) return completed;
    const account = await loadAccount(member);
    const ensureActive = async () => {
      const latest = await pool.query("SELECT payload FROM tracked_orders WHERE uniqid=$1", [orderId]);
      if (!active(latest.rows[0]?.payload)) throw deferred("Pulcip delivery paused. The assigned account is retained for verification.");
    };
    const reject = (stage, result) => {
      const message = failureDetails(`Pulcip ${stage}`, { ...result, diagnosticSecrets: [account.token, account.proxyUrl] });
      return Object.assign(new Error(message), { pulcipSafe: true, accountTokenInvalid: result?.response?.status === 401 });
    };
    let claimedIntent = false;
    let writeStarted = false;
    try {
      return await withGatewaySession(account, async (gatewayUser, gatewaySession) => {
        if (String(gatewayUser?.id ?? "") !== key[2] || !String(gatewaySession?.sessionId ?? "").trim()) {
          throw new Error("Pulcip Gateway identity or session does not match this stock account. No join was sent.");
        }
        const request = async (path, method = "GET", payload) => {
          await ensureActive();
          if (gatewaySession.isActive?.() === false) throw new Error("Pulcip Gateway disconnected.");
          if (method !== "GET") writeStarted = true;
          return send(path, account.proxyUrl, account.token, method, payload);
        };
        const identity = await request("users/@me");
        if (!identity.response.ok) throw reject("account check", identity);
        if (String(identity.payload?.id ?? "") !== key[2]) throw new Error("Pulcip REST identity does not match this stock account. No join was sent.");
        const memberPath = `guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(key[2])}`;
        const before = await request(memberPath);
        const verifiedMember = result => result.response.ok && String(result.payload?.user?.id ?? "") === key[2];
        if (before.response.ok) {
          if (!verifiedMember(before)) throw new Error("Pulcip membership response did not identify this account. No join was sent.");
          task = await read();
          const result = { alreadyMember: !task, pendingScreening: before.payload?.pending === true, provider: "pulcip" };
          if (task) await save("completed", result);
          return result;
        }
        if (![403, 404].includes(before.response.status)) throw reject("membership check", before);
        if (task) throw deferred("Pulcip is verifying an earlier join. Membership is not confirmed yet; the invite will not be submitted twice.");
        await ensureActive();
        const claimed = await pool.query(`INSERT INTO community_pulcip_join_tasks (order_id,guild_id,discord_user_id,attempt,state)
          VALUES ($1,$2,$3,$4,'submitted') ON CONFLICT DO NOTHING RETURNING *`, key);
        if (!claimed.rows[0]) {
          const result = finish(await read());
          if (result) return result;
          throw deferred("Pulcip is already processing this member. Waiting for membership verification.");
        }
        task = claimed.rows[0];
        claimedIntent = true;
        const accepted = await request(`invites/${encodeURIComponent(invite)}`, "POST", { session_id: gatewaySession.sessionId });
        if (!accepted.response.ok) {
          const error = reject("invite acceptance", accepted);
          if (!accepted.response.status || accepted.response.status >= 500) throw deferred(error.message + " Verify this account before retrying.");
          // A definite Discord rejection is an account result, not an uncertain write.
          await save("failed", { message: error.message, invalidToken: error.accountTokenInvalid === true });
          throw error;
        }
        if (accepted.payload?.guild?.id && String(accepted.payload.guild.id) !== guildId) throw deferred("Pulcip received a different server from the invite. Review membership before continuing.");
        const after = await request(memberPath);
        if (!verifiedMember(after)) throw deferred("Pulcip sent the join request; membership is not confirmed yet. Server approval may be required.");
        const result = { alreadyMember: false, pendingScreening: after.payload?.pending === true, provider: "pulcip" };
        await save("completed", result);
        return result;
      });
    } catch (error) {
      if (claimedIntent && !writeStarted) {
        await pool.query(`DELETE FROM community_pulcip_join_tasks WHERE ${where} AND state='submitted'`, key);
      }
      // Gateway/transport errors after the durable intent may follow a successful
      // Discord write. Keep the account reserved and perform read-only recovery.
      const latest = await read();
      if (latest?.state === "submitted") throw deferred(error.directJoinDeferred ? error.message : "Pulcip could not confirm the join response. Resume will verify this account without sending another invite.");
      if (error.directJoinDeferred || error.accountTokenInvalid || error.pulcipSafe) throw error;
      // Raw socket/proxy exceptions can contain credentials; expose fixed wording.
      throw new Error("Pulcip could not establish or verify the account's Gateway connection. No join was confirmed.");
    }
  };
}
