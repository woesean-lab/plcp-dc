import crypto from "node:crypto";
import { usesSalta7BoostHumanizer } from "../shared/boost-providers.mjs";
import { sanitizeHumanizerAvatar, validateHumanizerAvatar } from "./humanizer-avatar.mjs";
import { createHumanizerAvatarRateLimit } from "./humanizer-avatar-rate-limit.mjs";

const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode, expose: true }); };
const settled = row => ["success", "partial", "failed"].includes(row?.state) && !row.taskPending && !row.transportUncertain;
const humanized = row => !row?.skipped && settled(row) && row.state === "success";
const supported = new Set(["displayName", "bio", "pronouns", "avatar", "hypesquad"]);

export function publicHumanizerState(order, now = Date.now()) {
  const available = usesSalta7BoostHumanizer(order.boostProvider);
  const job = order.humanizerJob;
  const results = Array.isArray(job?.results) ? job.results : [];
  const scopedResults = Array.isArray(job?.targetIndices) ? job.targetIndices.map(index => results[index]).filter(Boolean) : results;
  const needsReview = Boolean(order.humanizerError) && !job;
  const busy = needsReview || ["queued", "running"].includes(order.humanizerStatus) || ["queued", "running"].includes(job?.status)
    || results.some(row => row.taskPending || row.transportUncertain);
  const expires = Date.parse(order.expiredAt ?? order.expired_at);
  const delivered = ["COMPLETED", "PARTIAL"].includes(String(order.status).toUpperCase());
  const expired = Number.isFinite(expires) && expires <= now;
  const used = results.length > 0 ? results.every(humanized) : order.humanizerStatus === "completed";
  const canStart = available && delivered && !expired && !busy && !used;
  const canStartAll = canStart && !results.some(humanized);
  const failed = scopedResults.filter(row => row.state === "failed" && settled(row)).length;
  return {
    available, canStart, canStartAll, running: busy,
    reason: !available ? "Profile customization is unavailable for this order." : expired ? "This order's support period has ended."
      : !delivered ? "Profile customization becomes available after delivery finishes." : needsReview ? "The previous update needs review. Please contact support." : busy ? "Your profile update is still being confirmed."
        : used ? "These profiles have already been humanized." : null,
    job: job ? { id: job.id, status: busy ? "running" : job.status, total: scopedResults.length,
      tokenIndex: job.targetIndices?.length === 1 ? job.targetIndices[0] : null,
      completed: scopedResults.filter(settled).length, succeeded: scopedResults.filter(row => row.state === "success" && settled(row)).length,
      partial: scopedResults.filter(row => row.state === "partial" && settled(row)).length, failed,
      canRetry: canStart && failed > 0 && results.every(row => settled(row) || row.skipped === true),
      skippedUsername: scopedResults.some(row => row.skippedFields?.includes("Username")),
      updatedAt: job.updatedAt ?? job.completedAt ?? job.startedAt } : null
  };
}

// Public monitors always receive this allowlist, including when an admin is signed in.
export function sanitizePublicBoostOrder(order, now = Date.now()) {
  const keys = ["uniqid", "status", "added", "amount", "quantity", "remains", "remaining", "delivered", "completed", "total",
    "createdAt", "created_at", "expiredAt", "expired_at", "serverId", "serverName", "serverIconUrl", "serverInvite", "serverMemberCount",
    "boostStockPool", "rotatingDurationDays", "duration", "durationMonths", "isEldoradoSale", "delay", "deliveryPaused", "deliveryPausedAt"];
  const result = Object.fromEntries(keys.filter(key => ["string", "number", "boolean"].includes(typeof order[key]) || order[key] === null).map(key => [key, order[key]]));
  const state = String(order.status ?? "").toUpperCase();
  const details = state === "COMPLETED" ? "Your boosts have been delivered." : state === "PARTIAL" ? "Some boosts could not be delivered."
    : state === "PAUSED" ? "Your boost delivery is paused."
    : state === "CANCELLED" ? "This order was cancelled." : state === "ERROR" ? "Delivery needs attention. Please contact support."
      : state === "HUMANIZING" ? "Account profiles are being prepared." : "Your boost delivery is in progress.";
  const allowedStatus = new Set(["joined", "joining", "boosted", "boosting", "failed", "skipped", "waiting", "queued", "pending", "verifying", "blocked", "partial", "replacing"]);
  const safeStatus = (value, fallback) => allowedStatus.has(value) ? value : fallback;
  const dcordResults = (Array.isArray(order.dcordResults) ? order.dcordResults : []).map((row, index) => ({
    index, token: "***", provider: "***", joinStatus: safeStatus(row?.joinStatus, row?.success || row?.boosted ? "joined" : ["error", "failed", "invalid", "locked"].includes(row?.status) ? "failed" : "waiting"),
    boostStatus: safeStatus(row?.boostStatus, row?.boosted ? "boosted" : ["error", "failed", "invalid", "locked"].includes(row?.status) ? "failed" : "waiting"),
    slots: Math.min(2, Math.max(0, Number(row?.boostCount ?? row?.slots) || (row?.boosted ? 2 : 0))),
    humanizerState: order.humanizerJob?.results?.[index]?.skipped ? null
      : ["success", "partial", "failed", "running", "pending"].includes(order.humanizerJob?.results?.[index]?.state) ? order.humanizerJob.results[index].state : null
  }));
  return { ...result, provider: "dcord", service: "DCORD-BOOSTS", deliveryProvider: "***", dcordResults, details, humanizer: publicHumanizerState(order, now) };
}

export function customHumanizerPackage(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)
    || Object.keys(input).some(key => !["displayName", "bio", "pronouns", "hypesquad", "avatar"].includes(key))) fail("Use the supported custom profile fields only.");
  const payload = { enabledFields: [], concurrency: 2 };
  for (const [key, target, maximum] of [["displayName", "displayNames", 32], ["bio", "bios", 190], ["pronouns", "pronouns", 40]]) {
    if (input[key] === undefined || input[key] === "") continue;
    if (typeof input[key] !== "string" || !input[key].trim() || input[key].length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(input[key])) fail(`${key} must contain 1–${maximum} characters.`);
    payload.enabledFields.push(key); payload[target] = [input[key].trim()];
  }
  if (input.hypesquad !== undefined && input.hypesquad !== "none") {
    if (!["random", "bravery", "brilliance", "balance"].includes(input.hypesquad)) fail("Choose a valid HypeSquad house.");
    payload.enabledFields.push("hypesquad"); payload.hypesquad = input.hypesquad;
  }
  if (input.avatar !== undefined && input.avatar !== "") {
    payload.enabledFields.push("avatar"); payload.avatars = [{ dataUrl: validateHumanizerAvatar(input.avatar) }];
  }
  if (!payload.enabledFields.length) fail("Enter at least one profile field.");
  return { id: null, name: "Custom profile", payload };
}

export function createPublicBoostHumanizer({ pool, service, loadTokens, loadKey, run, verifyAssignments, enabledFields, jobs,
  avatarRateLimit = createHumanizerAvatarRateLimit() }) {
  async function orderFor(req) {
    const id = String(req.params.uniqid ?? "").trim();
    if (!id || id.length > 160) fail("A valid order ID is required.");
    const result = await pool.query("SELECT payload FROM tracked_orders WHERE uniqid = $1 LIMIT 1", [id]);
    const order = result.rows[0]?.payload;
    if (!order || (order.provider !== "dcord" && order.service !== "DCORD-BOOSTS")) fail("Boost order could not be found.", 404);
    return order;
  }
  async function catalog(req, res) {
    try {
      const order = await orderFor(req);
      if (!publicHumanizerState(order).available) fail("Profile customization is unavailable for this order.", 409);
      const rows = await pool.query("SELECT id, name, payload FROM humanizer_packages ORDER BY updated_at DESC, name ASC");
      const packages = rows.rows.flatMap(row => {
        let recipe;
        try { recipe = service.recipe(row); } catch { return []; }
        const fields = enabledFields(row.payload?.enabledFields, row.payload).filter(field => supported.has(field));
        const counts = Object.fromEntries(fields.map(field => [field, recipe.values[field === "displayName" ? "name" : field]?.length ?? 0]));
        return [{ id: row.id, name: row.name, fields, counts }];
      });
      res.set("Cache-Control", "no-store").json({ packages });
    } catch (error) { sendError(res, error); }
  }
  function sendError(res, error) {
    const status = [400, 404, 409, 429].includes(error.statusCode) ? error.statusCode : 503;
    if (status === 429) res.set("Retry-After", String(error.retryAfter));
    res.status(status).set("Cache-Control", "no-store").json({ message: error.expose && status !== 503 ? error.message : "Profile customization is temporarily unavailable. Please try again." });
  }
  async function start(req, res) {
    try {
      const body = req.body;
      const hasUpload = body?.custom?.avatar !== undefined && body.custom.avatar !== "";
      if (hasUpload) avatarRateLimit(req);
      if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(key => !["mode", "packageId", "custom", "retryFailed", "jobId", "tokenIndex"].includes(key))) fail("Choose a package or enter custom profile fields.");
      const order = await orderFor(req);
      const state = publicHumanizerState(order);
      if (!state.canStart) fail(state.reason ?? "Profile customization is unavailable.", 409);
      const retry = body.retryFailed === true;
      if (!retry && String(body.jobId ?? "") !== String(order.humanizerJobId ?? "")) fail("Profile results changed. Refresh the monitor before starting a new update.", 409);
      if (!retry && body.mode === "custom" && humanized(order.humanizerJob?.results?.[body.tokenIndex])) {
        fail("This profile has already been humanized.", 409);
      }
      if (!retry && ["package", "custom-all"].includes(body.mode) && !state.canStartAll) {
        fail("Some profiles have already been humanized. Customize an unused profile or retry failed accounts instead.", 409);
      }
      let packageRow;
      if (retry) {
        if (!state.job?.canRetry || body.jobId !== state.job.id) fail("Profile results changed. Refresh the monitor before retrying.", 409);
        packageRow = order.humanizerPackageSnapshot;
        if (!packageRow && order.humanizerPackageId) packageRow = (await pool.query("SELECT id, name, payload FROM humanizer_packages WHERE id = $1 LIMIT 1", [order.humanizerPackageId])).rows[0];
      } else if (body.mode === "custom") {
        if (body.packageId !== undefined || !Number.isSafeInteger(body.tokenIndex) || body.tokenIndex < 0) fail("Choose one account to customize.");
        packageRow = customHumanizerPackage(body.custom);
      } else if (body.mode === "custom-all") {
        if (body.packageId !== undefined || body.tokenIndex !== undefined) fail("Custom all applies to every assigned account.");
        packageRow = { ...customHumanizerPackage(body.custom), name: "Custom all" };
      } else if (body.mode === "package") {
        if (body.custom !== undefined || body.tokenIndex !== undefined || typeof body.packageId !== "string" || !body.packageId.trim() || body.packageId.length > 160) fail("Choose a valid profile package for Humanize all.");
        packageRow = (await pool.query("SELECT id, name, payload FROM humanizer_packages WHERE id = $1 LIMIT 1", [body.packageId])).rows[0];
      } else fail("Choose a package or custom profile.");
      if (!packageRow) fail("This profile package is no longer available.", 404);
      // Saved custom retries and inline package images also incur image processing.
      if (!hasUpload && packageRow.payload?.avatars?.some(item => item?.dataUrl)) avatarRateLimit(req);
      const tokens = await loadTokens(order.uniqid);
      if (!tokens.length) fail("There are no accounts available to customize.", 409);
      if (!retry && body.mode === "custom" && body.tokenIndex >= tokens.length) fail("Choose a valid account to customize.");
      const targetIndices = retry ? (order.humanizerJob.targetIndices ?? tokens.map((_, index) => index)).filter(index => order.humanizerJob.results[index]?.state === "failed")
        : body.mode === "custom" ? [body.tokenIndex] : tokens.map((_, index) => index);
      await verifyAssignments(order, targetIndices.map(index => tokens[index]));
      if (packageRow.payload?.avatars?.some(item => item?.dataUrl)) {
        const avatars = [];
        for (const item of packageRow.payload.avatars) avatars.push(item?.dataUrl ? { dataUrl: await sanitizeHumanizerAvatar(item.dataUrl) } : item);
        packageRow = { ...packageRow, payload: { ...packageRow.payload, avatars } };
      }
      await loadKey();
      let prepared;
      try { prepared = retry ? await service.prepareRetry(packageRow, tokens, order.humanizerJob)
        : body.mode === "custom" ? await service.prepareTarget(packageRow, tokens, order.humanizerJob, body.tokenIndex, order.uniqid)
          : await service.prepare(packageRow, tokens); }
      catch (error) { if (error.statusCode === 503) throw error; fail(error.statusCode === 409 ? "Profile results changed. Refresh the monitor before retrying." : "This profile package cannot be applied. Please choose another package.", error.statusCode === 409 ? 409 : 400); }
      const jobId = crypto.randomUUID();
      const patch = { humanizerPackageId: packageRow.id, humanizerPackageName: packageRow.name, humanizerPackageSnapshot: packageRow,
        humanizerStatus: "running", humanizerJobId: jobId, humanizerJob: null, humanizerStartedAt: new Date().toISOString(), humanizerCompletedAt: null, humanizerError: null };
      const claimed = await pool.query(`UPDATE tracked_orders SET payload = payload || $2::jsonb, updated_at = NOW()
        WHERE uniqid = $1 AND COALESCE(payload->>'humanizerStatus', '') NOT IN ('running', 'queued')
          AND COALESCE(payload->>'humanizerJobId', '') = $3 AND payload->>'status' IN ('COMPLETED', 'PARTIAL') RETURNING payload`,
      [order.uniqid, JSON.stringify(patch), String(order.humanizerJobId ?? "")]);
      if (!claimed.rows.length) fail("This order changed. Refresh the monitor before trying again.", 409);
      void run(order.uniqid, tokens, packageRow, jobId, null, prepared).catch(async () => {
        await pool.query(`UPDATE tracked_orders SET payload = payload || $2::jsonb, updated_at = NOW() WHERE uniqid = $1 AND payload->>'humanizerJobId' = $3`,
          [order.uniqid, JSON.stringify({ humanizerStatus: "failed", humanizerError: "Profile customization could not finish." }), jobId]).catch(() => {});
      });
      const running = { ...claimed.rows[0].payload, humanizerJob: jobs.get(jobId) ?? null };
      res.status(202).set("Cache-Control", "no-store").json(sanitizePublicBoostOrder(running));
    } catch (error) { sendError(res, error); }
  }
  return { catalog, start };
}
