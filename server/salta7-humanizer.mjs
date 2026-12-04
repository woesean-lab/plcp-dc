import crypto from "node:crypto";
import { sanitizeHumanizerAvatar } from "./humanizer-avatar.mjs";

const names = { name: "Display name", bio: "Bio", pronouns: "Pronouns", avatar: "Avatar", hypesquad: "HypeSquad" };
const complete = result => ["success", "partial", "failed"].includes(result.state) && !result.taskPending && !result.transportUncertain;
const finished = result => complete(result) || result?.skipped === true;
const fingerprint = token => crypto.createHash("sha256").update(token).digest("hex");
const invalid = message => { throw Object.assign(new Error(message), { statusCode: 400, expose: true }); };
const conflict = message => { throw Object.assign(new Error(message), { statusCode: 409, expose: true }); };

export function createSalta7Humanizer({ client, jobs, enabledFields, extractToken, legacyExtractToken, legacyExtractTokens, loadAvatar, snapshot, concurrency, now = Date.now }) {
  const active = new Set();
  function recipe(packageRow) {
    const payload = packageRow?.payload ?? {};
    const enabled = new Set(enabledFields(payload.enabledFields, payload));
    const values = {};
    for (const [field, key, maximum] of [["displayName", "displayNames", 32], ["bio", "bios", 190], ["pronouns", "pronouns", 40], ["avatar", "avatars", null]]) {
      if (!enabled.has(field)) continue;
      const entries = Array.isArray(payload[key]) ? payload[key] : [];
      if (!entries.length) invalid(`The selected Humanizer package has no ${field} values.`);
      if (maximum && entries.some(value => typeof value !== "string" || !value.trim() || value.length > maximum)) invalid(`Salta7 ${field} values must contain 1–${maximum} characters.`);
      values[field === "displayName" ? "name" : field] = entries;
    }
    if (enabled.has("hypesquad")) {
      const house = new Map([["bravery", 1], ["brilliance", 2], ["balance", 3], ["random", "random"]]).get(payload.hypesquad);
      if (!house) invalid("Choose a supported HypeSquad value.");
      values.hypesquad = [house];
    }
    if (!Object.keys(values).length) invalid("This package has no fields supported by Salta7. Add avatar, display name, bio, pronouns or HypeSquad.");
    return { values, skipsUsername: enabled.has("username"), concurrency: Math.min(Math.max(Number.parseInt(payload.concurrency, 10) || 1, 1), 5) };
  }
  async function prepare(packageRow, tokens, retainedResults = null) {
    const options = recipe(packageRow);
    const avatars = new Map();
    const plans = [];
    for (let index = 0; index < tokens.length; index++) {
      const token = extractToken(tokens[index]);
      const fields = {};
      if (retainedResults?.[index]) { plans.push({ token, fields }); continue; }
      if (!token) invalid(`Boost token ${index + 1} is invalid.`);
      for (const [key, values] of Object.entries(options.values)) {
        const value = values[index % values.length];
        if (key === "avatar") {
          if (value?.dataUrl) {
            if (!avatars.has(value.dataUrl)) avatars.set(value.dataUrl, await sanitizeHumanizerAvatar(value.dataUrl));
            fields.avatar = avatars.get(value.dataUrl); continue;
          }
          const id = String(value?.id ?? "");
          if (!avatars.has(id)) avatars.set(id, await loadAvatar(id));
          if (!avatars.get(id)) invalid("A selected Humanizer avatar is no longer available.");
          fields.avatar = avatars.get(id);
        } else fields[key] = value;
      }
      plans.push({ token, fields });
    }
    return { ...options, plans, retainedResults };
  }
  async function prepareTarget(packageRow, tokens, previous, index, orderId) {
    if (!Number.isSafeInteger(index) || index < 0 || index >= tokens.length) invalid("Choose a valid account.");
    const retained = tokens.map((token, position) => {
      if (position === index) return null;
      const result = previous?.results?.[position];
      if (result?.accountFingerprint === fingerprint(extractToken(token)) && finished(result)) return structuredClone(result);
      return { id: `${orderId}:${position + 1}`, username: `Boost token ${position + 1}`, displayName: null, avatarUrl: null, categoryId: "dcord-boost",
        state: "cancelled", skipped: true, changed: [], error: null, gatewayFallback: false, startedAt: null, completedAt: null,
        accountFingerprint: fingerprint(extractToken(token)), requestedFields: [], skippedFields: [] };
    });
    return { ...await prepare(packageRow, tokens, retained), targetIndices: [index] };
  }
  async function prepareRetry(packageRow, tokens, previous) {
    if (!previous?.results?.length || previous.results.length !== tokens.length
      || !["completed", "failed"].includes(previous.status) || previous.results.some(result => !finished(result))) {
      conflict("Wait for a settled Humanizer result before retrying failed accounts.");
    }
    const targets = new Set(previous.targetIndices ?? tokens.map((_, index) => index));
    if (!previous.results.some((result, index) => targets.has(index) && result.state === "failed")) conflict("There are no failed Humanizer accounts to retry.");
    const retained = previous.results.map((result, index) => {
      // Earlier parsers selected a password segment or 2FA field. Permit a
      // retry only for that legacy fingerprint after a confirmed HTTP 400
      // rejection with no accepted provider task; uncertain work stays fenced.
      const legacyTokens = legacyExtractTokens?.(tokens[index]) ?? [legacyExtractToken?.(tokens[index])];
      const legacyRejected = result.state === "failed" && !result.providerTaskId && !result.taskPending && !result.transportUncertain
        && /HTTP 400\).*No valid tokens found/i.test(String(result.error ?? ""))
        && legacyTokens.some(token => typeof token === "string" && token && result.accountFingerprint === fingerprint(token));
      if (result.accountFingerprint !== fingerprint(extractToken(tokens[index])) && !legacyRejected) {
        conflict(`The assigned account for token ${index + 1} changed. Start a new Humanizer run for the current accounts.`);
      }
      return targets.has(index) && result.state === "failed" ? null : structuredClone(result);
    });
    return { ...await prepare(packageRow, tokens, retained), targetIndices: previous.targetIndices };
  }
  async function run(orderId, tokens, packageRow, jobId, onProgress = null, previous = null, prepared = null) {
    if (active.has(jobId)) return snapshot(jobs.get(jobId));
    active.add(jobId);
    try {
      // Resuming accepted jobs needs only their saved field names, not current package values/assets.
      const options = previous ? { concurrency: 5, plans: tokens.map((value, index) => ({ token: extractToken(value), fields: Object.fromEntries((previous.results?.[index]?.requestedFields ?? []).map(key => [key, "random"])) })) }
        : prepared ?? await prepare(packageRow, tokens);
      const timestamp = () => new Date(now()).toISOString();
      const job = { id: jobId, source: "boost-order", provider: "salta7", status: "running", createdAt: previous?.createdAt ?? timestamp(), startedAt: previous?.startedAt ?? timestamp(), completedAt: null,
        targetIndices: previous?.targetIndices ?? options.targetIndices,
        total: tokens.length, completed: 0, succeeded: 0, failed: 0, unavailable: [],
        results: options.plans.map((plan, index) => previous?.results?.[index] ? { ...previous.results[index] } : options.retainedResults?.[index] ? structuredClone(options.retainedResults[index]) : {
          id: `${orderId}:${index + 1}`, username: `Boost token ${index + 1}`, displayName: null, avatarUrl: null, categoryId: "dcord-boost", state: "pending", changed: [], error: null, gatewayFallback: false,
          startedAt: null, completedAt: null, accountFingerprint: fingerprint(plan.token), requestedFields: Object.keys(plan.fields), skippedFields: options.skipsUsername ? ["Username"] : []
        }) };
      jobs.set(jobId, job);
      const publish = async () => {
        job.completed = job.results.filter(complete).length;
        job.succeeded = job.results.filter(result => complete(result) && result.state === "success").length;
        job.failed = job.completed - job.succeeded;
        job.updatedAt = timestamp();
        await onProgress?.({ ...snapshot(job), provider: "salta7", updatedAt: job.updatedAt });
      };
      await publish();
      await concurrency(options.plans, options.concurrency, async (plan, index) => {
        const result = job.results[index];
        if (finished(result)) return;
        if (result.accountFingerprint !== fingerprint(plan.token)) {
          Object.assign(result, { state: "failed", taskPending: false, transportUncertain: false, error: "The assigned account changed. Review the previous Humanizer task before running again.", completedAt: timestamp() });
          await publish(); return;
        }
        if (previous && !result.providerTaskId) {
          Object.assign(result, { state: "pending", transportUncertain: true, error: "Humanizer was interrupted without a confirmed task ID. Verify this account before running again." });
          await publish(); return;
        }
        if (!result.providerTaskId) {
          result.submissionStartedAt = timestamp(); result.startedAt = timestamp(); result.state = "running";
          await publish();
        }
        const fields = result.providerTaskId ? Object.fromEntries(result.requestedFields.map(key => [key, plan.fields[key] ?? "random"])) : plan.fields;
        const outcome = await client.humanize(plan.token, fields, { existingTaskId: result.providerTaskId,
          onTaskCreated: async id => { result.providerTaskId = id; result.taskPending = true; await publish(); }, onPoll: publish });
        Object.assign(result, outcome, { transportUncertain: outcome.transportUncertain === true, changed: outcome.changed.map(key => names[key] ?? key), completedAt: outcome.taskPending ? null : timestamp() });
        if (!outcome.taskPending && result.skippedFields?.length) {
          result.error = [outcome.error, "Username skipped: Salta7 does not support changing usernames."].filter(Boolean).join(" ");
          if (result.state === "success") result.state = "partial";
        }
        await publish();
      });
      job.status = job.results.some(result => result.taskPending || result.transportUncertain) ? "running" : "completed";
      job.completedAt = job.status === "completed" ? timestamp() : null;
      await publish();
      return { ...snapshot(job), provider: "salta7", updatedAt: job.updatedAt };
    } finally { active.delete(jobId); }
  }
  return { recipe, prepare, prepareTarget, prepareRetry, run, isRunning: id => active.has(id) };
}
