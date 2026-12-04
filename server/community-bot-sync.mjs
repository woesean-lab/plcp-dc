import crypto from "node:crypto";
import { estimateBotSyncRemaining, recordBotSyncTiming } from "./community-bot-sync-timing.mjs";
import { describeBotSyncRoute, describeBotSyncPause, describeBotSyncFailure } from "./community-sync-route.mjs";

export const BOT_SYNC_STORAGE_SQL = `CREATE TABLE IF NOT EXISTS community_bot_sync_jobs (
  id TEXT PRIMARY KEY, client_id TEXT NOT NULL, payload JSONB NOT NULL, status TEXT NOT NULL,
  worker_token TEXT, lease_until TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS community_bot_sync_one_active ON community_bot_sync_jobs(client_id) WHERE status IN ('queued','running','paused');`;

// Keep the existing minimum cadence, without waiting for an interval boundary
// after slow account work. Only one tick is in flight at a time.
export function startBotSyncWorker({ tick, onError, intervalMs = 2_000, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let stopped = false, timer;
  const schedule = delay => {
    timer = setTimer(() => { timer = undefined; void run(); }, delay);
    timer?.unref?.();
  };
  const run = async () => {
    const startedAt = now();
    try { await tick(); }
    catch (error) { onError(error); }
    finally { if (!stopped) schedule(Math.max(0, intervalMs - (now() - startedAt))); }
  };
  schedule(intervalMs);
  return () => { stopped = true; if (timer !== undefined) clearTimer(timer); };
}

export function createBotSync({ pool, getConfig, loadBot, decrypt, synchronize, legacy, accountProxies }) {
  let running = false;
  const fail = (message, statusCode = 409) => Object.assign(new Error(message), { statusCode });
  const safe = row => {
    if (!row) return null;
    const { memberIds, failedIds, guildId, redirectUri, isDefault, timingSamplesMs, lastProgressAt, ...publicValue } = row.payload;
    return { id: row.id, clientId: row.client_id, status: row.status, ...publicValue,
      stopping: row.status === "cancelled" && Boolean(row.worker_token) && Date.parse(row.lease_until) > Date.now(),
      estimatedRemainingSeconds: estimateBotSyncRemaining(row.payload, row.status) };
  };
  async function configFor(clientId) {
    if (!/^\d{16,22}$/.test(String(clientId))) throw fail("Choose a configured bot.", 400);
    const base = await getConfig();
    if (!base.configured) throw fail("Configure Members Stock before syncing accounts.");
    const isDefault = clientId === base.clientId;
    const credentials = isDefault ? base : await loadBot(clientId);
    if (credentials.clientId !== clientId) throw fail("The bot configuration no longer matches this application.");
    return { ...credentials, clientId, guildId: base.guildId, isDefault, configured: true, ...(!isDefault ? { poolBotId: clientId } : {}) };
  }
  async function categories(clientId) {
    const config = await configFor(clientId);
    return (await pool.query("SELECT id,name FROM community_stock_categories WHERE guild_id=$1 ORDER BY name,id", [config.guildId])).rows;
  }
  async function plan(clientId, onlyIds, categoryId = null) {
    const config = await configFor(clientId);
    let categoryName;
    if (categoryId !== null && categoryId !== undefined && categoryId !== "") {
      if (typeof categoryId !== "string" || categoryId.length > 100) throw fail("Choose a valid stock category.", 400);
      const category = (await pool.query("SELECT id,name FROM community_stock_categories WHERE guild_id=$1 AND id=$2", [config.guildId, categoryId])).rows[0];
      if (!category) throw fail("This stock category is no longer available. Refresh categories.", 400);
      categoryName = category.name;
    } else categoryId = null;
    const records = await pool.query(`SELECT discord_user_id, encrypted_account_token, encrypted_access_token,
      encrypted_refresh_token, access_token_expires_at, encrypted_auth_proxy FROM community_oauth_joins WHERE guild_id=$1
      AND ($2::text[] IS NULL OR discord_user_id=ANY($2::text[])) AND ($3::text IS NULL OR stock_type=$3)
      ORDER BY sort_position, discord_user_id`, [config.guildId, onlyIds || null, categoryId]);
    const grants = config.isDefault ? [] : (await pool.query("SELECT discord_user_id, encrypted_value FROM community_bot_pool_credentials WHERE client_id=$1", [clientId])).rows;
    const byUser = new Map(grants.map(grant => [grant.discord_user_id, grant.encrypted_value]));
    const ids = []; let upToDate = 0, unavailable = 0;
    for (const record of records.rows) {
      let access = false, refresh = false, expiry = 0;
      try {
        if (config.isDefault) {
          access = Boolean(record.encrypted_access_token); refresh = Boolean(record.encrypted_refresh_token); expiry = Date.parse(record.access_token_expires_at);
        } else if (byUser.has(record.discord_user_id)) {
          const grant = JSON.parse(decrypt(byUser.get(record.discord_user_id)));
          if (grant.clientId === clientId) { access = Boolean(grant.accessToken); refresh = Boolean(grant.refreshToken); expiry = Date.parse(grant.expiresAt); }
        }
      } catch { /* A stored account token can replace an unreadable grant. */ }
      if (access && expiry > Date.now() + 48 * 60 * 60 * 1000) upToDate++;
      else if (record.encrypted_account_token || refresh) ids.push(record.discord_user_id);
      else unavailable++;
    }
    const pendingIds = new Set(ids);
    const missingProxyIds = accountProxies ? await accountProxies.missing(records.rows.filter(record => pendingIds.has(record.discord_user_id))) : [];
    return { config, ids, ...(categoryId ? { categoryId, categoryName } : {}), totalAccounts: records.rows.length, pending: ids.length, upToDate, unavailable,
      ...(accountProxies ? { missingProxyCount: missingProxyIds.length, missingProxyIds: missingProxyIds.slice(0, 250) } : {}) };
  }
  async function preview(clientId, categoryId) {
    const { config, ids, ...summary } = await plan(clientId, undefined, categoryId);
    return summary;
  }
  async function saveProxies(clientId, input) {
    if (!accountProxies) throw fail("Account proxy settings are unavailable.");
    if (!input || typeof input !== "object" || Array.isArray(input)) throw fail("Enter account proxies.", 400);
    const { config, categoryId } = await plan(clientId, undefined, input.categoryId);
    await accountProxies.save(config.guildId, categoryId, input.proxies);
    return preview(clientId, categoryId);
  }
  async function latest(clientId) {
    const config = await configFor(clientId);
    if (!config.isDefault && legacy) {
      const job = await legacy.latest(clientId);
      if (job && (["queued", "running", "paused"].includes(job.status) || job.stopping)) return { ...job, legacy: true };
    }
    return safe((await pool.query("SELECT * FROM community_bot_sync_jobs WHERE client_id=$1 ORDER BY created_at DESC LIMIT 1", [clientId])).rows[0]);
  }
  async function notifications() {
    const result = await pool.query(`SELECT jobs.id,jobs.client_id,jobs.status,jobs.legacy,jobs.updated_at,jobs.worker_token,jobs.lease_until,
      COALESCE(bots.name,CASE WHEN payload->>'isDefault'='true' THEN 'Default bot' ELSE 'Bot '||jobs.client_id END) AS bot_name,
      jsonb_build_object('total',payload->'total','processed',payload->'processed','succeeded',payload->'succeeded',
        'failed',payload->'failed','details',payload->'details','pauseReason',payload->'pauseReason','categoryId',payload->'categoryId','categoryName',payload->'categoryName',
        'timingSamplesMs',payload->'timingSamplesMs','lastProgressAt',payload->'lastProgressAt') AS payload
      FROM (SELECT DISTINCT ON (client_id) * FROM (
        SELECT id,client_id,status,payload,created_at,updated_at,worker_token,lease_until,FALSE AS legacy FROM community_bot_sync_jobs
        UNION ALL
        SELECT id,client_id,status,payload,created_at,updated_at,worker_token,lease_until,TRUE AS legacy FROM community_bot_authorization_jobs
      ) AS history WHERE status IN ('queued','running','paused') OR updated_at>NOW()-INTERVAL '5 minutes'
      ORDER BY client_id,created_at DESC) AS jobs
      LEFT JOIN community_bot_pool AS bots ON bots.client_id=jobs.client_id
      ORDER BY jobs.created_at`);
    return result.rows.map(row => ({ ...safe(row), legacy: row.legacy, botName: row.bot_name, updatedAt: row.updated_at, errors: [] }));
  }
  async function start(clientId, input = {}, redirectUri) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw fail("Choose a valid sync action.", 400);
    if (input.retryFailed !== undefined && typeof input.retryFailed !== "boolean") throw fail("Choose a valid retry action.", 400);
    let onlyIds;
    let categoryId = input.categoryId;
    if (input.retryFailed) {
      const previous = (await pool.query("SELECT * FROM community_bot_sync_jobs WHERE client_id=$1 ORDER BY created_at DESC LIMIT 1", [clientId])).rows[0];
      if (!previous || !["completed", "cancelled"].includes(previous.status) || !previous.payload.failedIds?.length) throw fail("No failed accounts are available to retry.");
      onlyIds = previous.payload.failedIds;
      if (categoryId !== undefined && (categoryId || null) !== (previous.payload.categoryId || null)) throw fail("Retry failed uses the previous sync's category. Select that category before retrying.", 400);
      categoryId = previous.payload.categoryId || null;
    }
    const { config, ids, missingProxyIds, ...summary } = await plan(clientId, onlyIds, categoryId);
    if (summary.missingProxyCount) throw fail(`${summary.missingProxyCount} ${summary.missingProxyCount === 1 ? "account has" : "accounts have"} no proxy. Add the missing proxies in this sync window before syncing.`);
    const occupied = await pool.query(`SELECT id FROM community_bot_sync_jobs WHERE client_id=$1 AND
      (status IN ('queued','running','paused') OR (worker_token IS NOT NULL AND lease_until>NOW()))`, [clientId]);
    if (occupied.rows.length) throw fail("This bot already has a sync in progress. Resume or stop it first.");
    if (!config.isDefault) {
      const earlier = await pool.query("SELECT id FROM community_bot_authorization_jobs WHERE client_id=$1 AND (status IN ('queued','running','paused') OR (worker_token IS NOT NULL AND lease_until>NOW()))", [clientId]);
      if (earlier.rows.length) throw fail("An earlier authorization job is still active for this bot. Wait for it to finish.");
    }
    const payload = { ...summary, memberIds: ids, failedIds: [], guildId: config.guildId, isDefault: config.isDefault, redirectUri,
      total: ids.length, processed: 0, succeeded: 0, failed: 0, errors: [], timingSamplesMs: [], lastProgressAt: new Date().toISOString(), details: ids.length ? "" : "All eligible accounts are up to date." };
    try {
      return safe((await pool.query("INSERT INTO community_bot_sync_jobs(id,client_id,payload,status) VALUES ($1,$2,$3::jsonb,$4) RETURNING *",
        [crypto.randomUUID(), clientId, JSON.stringify(payload), ids.length ? "queued" : "completed"])).rows[0]);
    } catch (error) { if (error.code === "23505") throw fail("This bot already has a sync in progress."); throw error; }
  }
  async function resume(clientId) {
    await configFor(clientId);
    const current = await latest(clientId);
    if (accountProxies && current?.status === "paused") {
      const summary = await preview(clientId, current.categoryId);
      if (summary.missingProxyCount) throw fail(`${summary.missingProxyCount} ${summary.missingProxyCount === 1 ? "account has" : "accounts have"} no proxy. Add the missing proxies in this sync window before resuming.`);
    }
    if (current?.legacy && current.status === "paused") return { ...await legacy.resume(clientId), legacy: true };
    const result = await pool.query("UPDATE community_bot_sync_jobs SET status='queued',payload=(payload-'details'-'pauseReason') || jsonb_build_object('lastProgressAt',NOW()),updated_at=NOW() WHERE client_id=$1 AND status='paused' RETURNING *", [clientId]);
    if (!result.rows.length) throw fail("No paused sync was found.");
    return safe(result.rows[0]);
  }
  async function cancel(clientId) {
    await configFor(clientId);
    const current = await latest(clientId);
    if (current?.legacy) return { ...await legacy.cancel(clientId), legacy: true };
    const result = await pool.query("UPDATE community_bot_sync_jobs SET status='cancelled',updated_at=NOW() WHERE client_id=$1 AND status IN ('queued','running','paused') RETURNING *", [clientId]);
    if (!result.rows.length) throw fail("No active sync was found.");
    return safe(result.rows[0]);
  }
  async function tick() {
    if (running) return;
    running = true; let heartbeat;
    try {
      const owner = crypto.randomUUID();
      const row = (await pool.query(`UPDATE community_bot_sync_jobs SET status='running',worker_token=$1,lease_until=NOW()+INTERVAL '3 minutes'
        WHERE id=(SELECT id FROM community_bot_sync_jobs WHERE status IN ('queued','running') AND
        (lease_until IS NULL OR lease_until<NOW()) ORDER BY updated_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`, [owner])).rows[0];
      if (!row) return;
      heartbeat = setInterval(() => { void pool.query("UPDATE community_bot_sync_jobs SET lease_until=NOW()+INTERVAL '3 minutes' WHERE id=$1 AND worker_token=$2", [row.id, owner]).catch(() => {}); }, 30_000);
      heartbeat.unref();
      const progress = row.payload;
      const accountStartedAt = Date.now();
      const userId = progress.memberIds[progress.processed];
      let route = null;
      const onSyncRoute = async input => {
        route = describeBotSyncRoute(input, userId);
        progress.route = route;
        // Publish before Discord work, using the same lease as the account result.
        const saved = await pool.query(`UPDATE community_bot_sync_jobs SET payload=jsonb_set(payload,'{route}',$2::jsonb),updated_at=NOW()
          WHERE id=$1 AND worker_token=$3 RETURNING id`, [row.id, JSON.stringify(route), owner]);
        if (!saved.rows.length) throw Object.assign(new Error("This sync worker no longer owns the account."), { syncConfigurationInvalid: true });
      };
      let status = "queued";
      let accountFailure = null;
      try {
        let config;
        try {
          config = await configFor(row.client_id);
          if (config.guildId !== progress.guildId || config.isDefault !== progress.isDefault) throw fail("The stock or bot configuration changed. Stop this sync and start a new one.");
        } catch (error) { error.syncConfigurationInvalid = true; throw error; }
        const member = (await pool.query("SELECT * FROM community_oauth_joins WHERE guild_id=$1 AND discord_user_id=$2", [progress.guildId, userId])).rows[0];
        if (!member) throw new Error("This account is no longer in stock.");
        if (progress.categoryId && member.stock_type !== progress.categoryId) throw new Error("This account is no longer in the selected category.");
        await synchronize({ ...config, redirectUri: progress.redirectUri, onSyncRoute }, member);
        progress.succeeded++;
      } catch (error) {
        if (error.syncConfigurationInvalid) {
          status = "paused";
          progress.pauseReason = describeBotSyncPause(error, route, userId);
          progress.details = progress.pauseReason.message;
        } else {
          progress.failed++; progress.failedIds.push(userId);
          accountFailure = describeBotSyncFailure(error, route, userId);
          const message = error.statusCode === 429 || error.oauthRefreshTransient || error.statusCode >= 500
            ? accountFailure.message : String(error.message || "Authorization failed.").slice(0, 300);
          if (progress.errors.length < 25) progress.errors.push({ userId, message });
          delete progress.pauseReason;
          delete progress.details;
        }
      }
      if (route) {
        progress.route = { ...route, status: status === "paused" ? "paused" : progress.failedIds.includes(userId) ? "failed" : "succeeded", updatedAt: new Date().toISOString(), ...(status === "paused" ? { failure: progress.pauseReason } : accountFailure ? { failure: accountFailure } : {}) };
        progress.routes = [progress.route, ...(progress.routes ?? [])].slice(0, 25);
      } else delete progress.route;
      if (status !== "paused") { progress.processed++; recordBotSyncTiming(progress, accountStartedAt); }
      if (progress.processed >= progress.total) status = "completed";
      await pool.query(`UPDATE community_bot_sync_jobs SET payload=$2::jsonb,status=CASE WHEN status='cancelled' THEN status ELSE $3 END,
        worker_token=NULL,lease_until=NULL,updated_at=NOW() WHERE id=$1 AND worker_token=$4`, [row.id, JSON.stringify(progress), status, owner]);
    } finally { if (heartbeat) clearInterval(heartbeat); running = false; }
  }
  return { categories, preview, saveProxies, latest, notifications, start, resume, cancel, tick };
}

export function registerBotSync(app, requireSession, service) {
  const wrap = action => async (req, res, next) => { try { res.set("Cache-Control", "no-store").json(await action(req)); } catch (error) { next(error); } };
  const base = "/api/community/bots/:clientId/sync";
  app.get("/api/community/bot-sync-jobs", requireSession, wrap(() => service.notifications()));
  app.get(`${base}/categories`, requireSession, wrap(req => service.categories(req.params.clientId)));
  app.get(`${base}/preview`, requireSession, wrap(req => service.preview(req.params.clientId, req.query?.categoryId)));
  app.post(`${base}/proxies`, requireSession, wrap(req => service.saveProxies(req.params.clientId, req.body)));
  app.get(base, requireSession, wrap(req => service.latest(req.params.clientId)));
  app.post(base, requireSession, wrap(req => service.start(req.params.clientId, req.body, `${req.protocol}://${req.get("host")}/api/community/oauth/callback`)));
  app.post(`${base}/resume`, requireSession, wrap(req => service.resume(req.params.clientId)));
  app.post(`${base}/cancel`, requireSession, wrap(req => service.cancel(req.params.clientId)));
}
