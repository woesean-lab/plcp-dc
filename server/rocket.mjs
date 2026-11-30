import { discordFailureEvidence } from "./discord-join-diagnostics.mjs";

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode, expose: true });
const validId = id => typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);

export function normalizeRocketInput(value) {
  const match = String(value?.invite ?? "").trim().match(/^(?:https?:\/\/)?(?:(?:www\.)?(?:discord\.gg\/|discord(?:app)?\.com\/invite\/))?([a-zA-Z0-9_-]{2,100})\/?(?:[?#].*)?$/);
  if (!match) throw fail("Enter a valid Discord invite.");
  if (!Number.isInteger(value?.amount) || value.amount < 1 || value.amount > 500) throw fail("Choose from 1 to 500 accounts.");
  if (![1, 3].includes(value?.duration)) throw fail("Choose 1 month or 3 months stock.");
  return { invite: match[1], amount: value.amount, duration: value.duration };
}

// Use the existing Onliner IDENTIFY/session workflow before REST. The temporary
// session belongs to this run; no persistent Onliner account is created.
// `send` retains Humanizer headers, fingerprint and bounded HTTP 429 handling.
export function createRocketJoiner({ send, withGatewaySession, answerField, failureDetails }) {
  return async function join({ token, proxyUrl }, { invite, guildId }) {
    return withGatewaySession({ id: null, token, proxyUrl, onlinerAccountId: null }, (gatewayUser, gatewaySession) =>
      joinInSession(token, proxyUrl, invite, guildId, gatewayUser, gatewaySession));
  };

  async function joinInSession(token, proxyUrl, invite, guildId, gatewayUser, gatewaySession) {
    const sessionId = String(gatewaySession?.sessionId ?? "").trim();
    if (!sessionId) throw Object.assign(new Error("Rocket Gateway did not return a session ID. No join was sent."), { uncertain: false });
    const request = (path, method = "GET", payload) => {
      if (gatewaySession?.isActive?.() === false) {
        throw Object.assign(new Error("Rocket Gateway disconnected. No further requests were sent; check this account before retrying."), { uncertain: true });
      }
      return send(path, proxyUrl, token, method, payload);
    };
    const reject = (label, result) => {
      const safeResult = { ...result, diagnosticSecrets: [token, proxyUrl] };
      const evidence = discordFailureEvidence(safeResult);
      const message = result?.response?.status === 401
        ? `${label} failed (HTTP 401): Discord rejected this account's authentication. Check the saved token and its stock line format before retrying.`
        : failureDetails(label, safeResult);
      const details = evidence.verificationRequired
        ? `${evidence.discordMessage ? ` Discord message: ${evidence.discordMessage}.` : ""} Response fields: ${evidence.verificationFields.join(", ")}.`
        : "";
      const error = new Error(message + details);
      error.rocketDiagnostics = { stage: label, ...evidence };
      error.uncertain = !result?.response?.status || result.response.status >= 500;
      throw error;
    };
    const identity = await request("users/@me");
    if (!identity.response.ok || !identity.payload?.id) reject("Rocket account check", identity);
    if (String(gatewayUser?.id ?? "") !== String(identity.payload.id)) {
      throw Object.assign(new Error("Rocket REST identity does not match its Gateway account. No join was sent."), { uncertain: false });
    }
    const memberPath = `guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(identity.payload.id)}`;
    const before = await request(memberPath);
    if (before.response.ok && before.payload?.pending !== true) return { state: "already_member", message: "Already in server." };
    if (!before.response.ok && ![403, 404].includes(before.response.status)) reject("Rocket membership check", before);

    // A pending member has already accepted the invite. Do not join it twice.
    if (!before.response.ok) {
      const accepted = await request(`invites/${encodeURIComponent(invite)}`, "POST", { session_id: sessionId });
      if (!accepted.response.ok) reject("Rocket invite acceptance", accepted);
      if (accepted.payload?.guild?.id && String(accepted.payload.guild.id) !== String(guildId)) throw new Error("Rocket received a different server from the invite.");
      const after = await request(memberPath);
      if (after.response.ok && after.payload?.pending !== true) return { state: "joined", message: "Joined server." };
      if (!after.response.ok && ![403, 404].includes(after.response.status)) reject("Rocket membership verification", after);
    }

    const params = new URLSearchParams({ with_guild: "false", invite_code: invite });
    const verification = await request(`guilds/${encodeURIComponent(guildId)}/member-verification?${params}`);
    if (!verification.response.ok) reject("Rocket application form read", verification);
    const fields = verification.payload?.form_fields;
    if (!Array.isArray(fields) || !fields.length || fields.some(field => !["TERMS", "TEXT_INPUT", "PARAGRAPH", "MULTIPLE_CHOICE"].includes(String(field?.field_type ?? "").toUpperCase()))) {
      throw Object.assign(new Error("Rocket could not confirm membership or read a supported application form. Check this account before retrying."), { uncertain: true });
    }
    const application = await request(`guilds/${encodeURIComponent(guildId)}/requests/@me`, "PUT", {
      version: verification.payload.version ?? null, form_fields: fields.map(answerField)
    });
    if (!application.response.ok) reject("Rocket application submission", application);
    // Submission is not approval. Only a verified member is counted as joined.
    const member = await request(memberPath);
    if (member.response.ok && member.payload?.pending !== true) return { state: "joined", message: "Joined server." };
    return { state: "application_submitted", message: "Application submitted; awaiting server approval." };
  }
}

export function createRocketService({ load, save, claim, prepare, join, now = Date.now }) {
  const active = new Set();
  const key = id => `rocket_join_${id}`;
  const stamp = () => new Date(now()).toISOString();
  async function read(id) {
    if (!validId(id)) throw fail("Invalid Rocket run ID.");
    const raw = await load(key(id));
    if (!raw) throw fail("Rocket run was not found.", 404);
    const run = JSON.parse(raw);
    if (run.status === "running" && !active.has(id) && now() - Date.parse(run.updatedAt) > 300000) {
      return { ...run, status: "uncertain", message: "This run stopped reporting progress. Check the accounts before starting another run." };
    }
    return run;
  }
  async function start(input, id) {
    input = normalizeRocketInput(input);
    if (!validId(id)) throw fail("A valid request ID is required.");
    const existing = await load(key(id));
    if (existing) {
      const run = await read(id);
      if (JSON.stringify(run.input) !== JSON.stringify(input)) throw fail("This request ID belongs to a different Rocket run.", 409);
      return run;
    }
    const run = { id, input, status: "running", startedAt: stamp(), updatedAt: stamp(), results: [], message: "Preparing Rocket join." };
    // The encrypted database claim deduplicates HTTP retries across processes.
    if (!await claim(key(id), JSON.stringify(run))) return start(input, id);
    active.add(id);
    async function execute() {
      try {
        const { accounts, guildId, guildName } = await prepare(input);
        run.guildId = guildId; run.guildName = guildName;
        run.message = "Joining accounts.";
        await save(key(id), JSON.stringify(run));
        for (let index = 0; index < accounts.length; index += 1) {
          let result;
          try { result = await join(accounts[index], { invite: input.invite, guildId }); }
          catch (error) {
            // Transport failures may follow an accepted write. Never auto-resubmit.
            result = {
              state: error?.uncertain === false ? "failed" : "uncertain",
              message: safeRocketError(error, accounts[index]),
              ...(error?.rocketDiagnostics ? { diagnostics: error.rocketDiagnostics } : {})
            };
          }
          run.results.push({ account: index + 1, ...result });
          run.updatedAt = stamp();
          await save(key(id), JSON.stringify(run));
        }
        run.status = run.results.some(result => result.state === "uncertain") ? "uncertain"
          : run.results.length > 0 && run.results.every(result => result.state === "failed") ? "failed" : "completed";
        run.message = run.status === "uncertain" ? "Some results could not be confirmed. Check those accounts before retrying."
          : run.status === "failed" ? "Rocket failed for every selected account. Review the account errors before retrying." : "Rocket join finished.";
      } catch (error) {
        run.status = run.results.length ? "uncertain" : "failed";
        run.message = !run.results.length && error?.expose === true ? String(error.message).slice(0, 300) : "Rocket could not finish this run. Check stock, proxies and saved results before retrying.";
      } finally {
        run.updatedAt = stamp(); run.finishedAt = stamp();
        try { await save(key(id), JSON.stringify(run)); } finally { active.delete(id); }
      }
    }
    void execute().catch(() => { /* Keep the last durable snapshot; never retry Discord writes. */ });
    return structuredClone(run);
  }
  return { start, read };
}

function safeRocketError(error, account) {
  let message = String(error?.message || "Rocket could not confirm this account's result.");
  for (const secret of [account.token, account.proxyUrl]) if (secret) message = message.split(secret).join("[redacted]");
  return message.replace(/\b(?:https?|socks4a?|socks5h?):\/\/[^\s"<>]+/gi, "[redacted URL]").replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 400);
}

export function registerRocketRoutes(app, { requireSession, service }) {
  app.post("/api/rocket/joins", requireSession, async (req, res, next) => {
    try { res.status(202).set("Cache-Control", "no-store").json(await service.start(req.body, req.body?.requestId)); }
    catch (error) { next(error); }
  });
  app.get("/api/rocket/joins/:id", requireSession, async (req, res, next) => {
    try { res.set("Cache-Control", "no-store").json(await service.read(String(req.params.id))); }
    catch (error) { next(error); }
  });
}
