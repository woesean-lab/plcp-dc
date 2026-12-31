import crypto from "node:crypto";

export const SOLARIX_RECEIPT_PREFIX = "solarix_aio_delivery_";
const fail = (message, statusCode = 400, uncertain = false) => Object.assign(new Error(message), { statusCode, uncertain, expose: true });
const unconfirmedResult = reason => fail(`SolarixAIO returned ${reason}. Compare the order reference in its panel before placing another order.`, 502, true);
const validProviderOrderId = id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,200}$/.test(id);
const providerProcessing = status => ["pending", "processing"].includes(status);
const statusIntervalMs = 5_000;
export const solarixSignature = (secret, timestamp, body = "") => crypto.createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");

export function normalizeSolarixCredentials(value) {
  const slug = typeof value?.slug === "string" ? value.slug.trim() : "";
  const secret = typeof value?.secret === "string" ? value.secret.trim() : "";
  if (!/^[a-zA-Z0-9_-]{1,200}$/.test(slug) || !secret || secret.length > 2000 || /[\r\n]/.test(secret)) throw fail("Enter a valid SolarixAIO slug and secret.");
  return { slug, secret };
}

export function normalizeSolarixDelivery(value) {
  const match = String(value?.invite ?? "").trim().match(/^(?:https?:\/\/)?(?:(?:www\.)?(?:discord\.gg\/|discord(?:app)?\.com\/invite\/))?([a-zA-Z0-9_-]{2,100})\/?(?:[?#].*)?$/);
  if (!match) throw fail("Enter a valid Discord invite.");
  if (!Number.isInteger(value?.amount) || value.amount < 2 || value.amount > 1000 || value.amount % 2) throw fail("Choose an even boost amount from 2 to 1000.");
  if (!["1m", "3m"].includes(value?.duration)) throw fail("Choose 1 month or 3 months.");
  return { invite: match[1], amount: value.amount, duration: value.duration };
}

// SolarixAIO requests amounts in boosts and returns delivery counts in accounts.
// Each successful account contributes two boosts to the dashboard's total.
export function normalizeSolarixResult(value, input) {
  if (typeof value?.orderId !== "string" || !value.orderId.trim() || value.orderId.length > 200) throw unconfirmedResult("a result without a valid order ID");
  if (!/^\d{17,22}$/.test(String(value.guildId ?? ""))) throw unconfirmedResult("a result without a valid Discord server ID");
  if (!Number.isSafeInteger(value.boosted) || value.boosted < 0 || value.boosted > input.amount / 2
    || !Number.isSafeInteger(value.failed) || value.failed < 0 || value.failed > Math.floor(Number.MAX_SAFE_INTEGER / 2)) {
    throw unconfirmedResult("delivery counts that could not be verified");
  }
  return { orderId: value.orderId, guildId: String(value.guildId), guildName: String(value.guildName ?? "").replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 100), boosted: value.boosted * 2, failed: value.failed * 2, successfulAccounts: value.boosted, failedAccounts: value.failed, countUnit: "boosts" };
}

export function createSolarixClient({ credentials, fetch: transport = globalThis.fetch, now = Date.now }) {
  const { slug, secret } = normalizeSolarixCredentials(credentials);
  async function request(suffix, payload) {
    const submitting = payload !== undefined;
    const checking = suffix.startsWith("/status/");
    const body = submitting ? JSON.stringify(payload) : "";
    const timestamp = String(Math.floor(now() / 1000));
    let response, raw;
    try {
      response = await transport(`https://api.solarixaio.com/tools/public/boost-bot/orders/${encodeURIComponent(slug)}${suffix}`, {
        method: submitting ? "POST" : "GET", redirect: "error",
        headers: { Accept: "application/json", "X-Timestamp": timestamp, "X-Signature": solarixSignature(secret, timestamp, body), ...(submitting ? { "Content-Type": "application/json" } : {}) },
        ...(submitting ? { body } : {}), signal: AbortSignal.timeout(submitting ? 180000 : 15000)
      });
      raw = await response.text();
    } catch { throw fail(submitting ? "SolarixAIO did not confirm the result. Check its panel before placing another order." : checking ? "SolarixAIO status could not be reached." : "SolarixAIO stock could not be reached.", 502, submitting); }
    if (!response.ok) {
      const messages = { 400: "SolarixAIO rejected the invite, amount or available stock.", 401: "SolarixAIO rejected the slug or secret.", 403: "The SolarixAIO Boost Bot license is inactive.", 404: "The SolarixAIO integration is disabled or the slug is incorrect.", 429: "SolarixAIO rate limited this request. Wait before trying again." };
      throw fail(messages[response.status] || "SolarixAIO did not confirm the result. Check its panel before placing another order.", response.status >= 500 ? 502 : response.status, submitting && ![400, 401, 403, 404, 429].includes(response.status));
    }
    const signedAt = response.headers.get("X-Timestamp") || "";
    const signature = response.headers.get("X-Signature") || "";
    const expected = solarixSignature(secret, signedAt, raw);
    if (!/^\d{10,12}$/.test(signedAt) || Math.abs(now() / 1000 - Number(signedAt)) > 300 || !/^[a-f0-9]{64}$/i.test(signature) || !crypto.timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(expected, "hex"))) throw fail("SolarixAIO returned a response that could not be verified.", 502, submitting);
    try { return JSON.parse(raw); } catch { throw fail("SolarixAIO returned an unreadable response.", 502, submitting); }
  }
  async function stock() {
    const payload = await request("/stock");
    if (!Array.isArray(payload?.tiers)) throw fail("SolarixAIO returned invalid stock counts.", 502);
    const tiers = ["1m", "3m"].flatMap(duration => {
      const matches = payload.tiers.filter(item => item?.duration === duration);
      if (!matches.length) return [];
      const row = matches[0];
      if (matches.length > 1 || !Number.isSafeInteger(row.tokens) || row.tokens < 0 || !Number.isSafeInteger(row.boosts) || row.boosts !== row.tokens * 2) throw fail("SolarixAIO returned invalid stock counts.", 502);
      return { duration, label: duration === "1m" ? "1 Month" : "3 Months", tokens: row.tokens, boosts: row.boosts };
    });
    if (!tiers.length) throw fail("SolarixAIO returned no supported stock tiers.", 502);
    return { tiers, checkedAt: new Date(now()).toISOString() };
  }
  async function submit(delivery, requestId) {
    const input = normalizeSolarixDelivery(delivery);
    const value = await request("", { ...input, order_ref: requestId });
    if (typeof value?.orderRef !== "string" || !value.orderRef) throw unconfirmedResult("a result without an order reference");
    if (value.orderRef !== requestId) throw unconfirmedResult("a different order reference");
    if (providerProcessing(value.status)) {
      if (!validProviderOrderId(value.orderId)) throw unconfirmedResult("an accepted order without a valid order ID");
      return { orderId: value.orderId, status: value.status };
    }
    return normalizeSolarixResult(value, input);
  }
  async function status(orderId, input, expectedRef) {
    if (!validProviderOrderId(orderId)) throw unconfirmedResult("an invalid order ID");
    const value = await request(`/status/${encodeURIComponent(orderId)}`);
    if (value?.orderId !== orderId) throw unconfirmedResult("a different order ID");
    if (value.orderRef != null && expectedRef != null && value.orderRef !== expectedRef) throw unconfirmedResult("a different order reference");
    if (providerProcessing(value.status)) return null;
    if (!["completed", "failed"].includes(value.status)) throw unconfirmedResult("an unknown order status");
    let invite;
    try { invite = normalizeSolarixDelivery({ ...input, invite: value.result?.invite }).invite; }
    catch { throw unconfirmedResult("a delivery result without a valid invite"); }
    if (invite !== input.invite) throw unconfirmedResult("a delivery result for a different invite");
    return normalizeSolarixResult({ ...value.result, orderId }, input);
  }
  return { stock, submit, status };
}

// Receipts are separate from tracked orders. An atomic claim prevents repeat
// submissions across HTTP retries and web processes; restarts never resubmit.
export function createSolarixService({ load, save, claim, remove, replace = async (key, previous, next) => {
  if (await load(key) === previous) await save(key, next);
}, bindOrder = ({ key, previous, receipt }) => replace(key, previous, JSON.stringify(receipt)),
  fetch: transport, now = Date.now, sleep = ms => new Promise(resolve => setTimeout(resolve, ms).unref()) }) {
  const configKey = "solarix_aio_config";
  const receiptKey = id => SOLARIX_RECEIPT_PREFIX + id;
  const validId = id => typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
  const executions = new Map();
  const statusChecks = new Map();
  let cachedStock = null;
  async function credentials() {
    const raw = await load(configKey);
    if (!raw) throw fail("Configure SolarixAIO in Settings → Connections.", 503);
    return normalizeSolarixCredentials(JSON.parse(raw));
  }
  const client = config => createSolarixClient({ credentials: config, fetch: transport, now });
  async function config() {
    const raw = await load(configKey);
    const value = raw ? normalizeSolarixCredentials(JSON.parse(raw)) : null;
    return { configured: Boolean(value), slug: value?.slug || "", secretSuffix: value?.secret.slice(-4) || "" };
  }
  async function saveConfig(value) {
    const next = normalizeSolarixCredentials(value);
    await client(next).stock();
    await save(configKey, JSON.stringify(next)); cachedStock = null;
    return config();
  }
  async function clearConfig() { await remove(configKey); cachedStock = null; }
  async function stock() {
    const config = await credentials();
    const fingerprint = crypto.createHash("sha256").update(JSON.stringify(config)).digest("hex");
    if (cachedStock?.fingerprint === fingerprint && now() - cachedStock.time < 15000) return cachedStock.value;
    const value = await client(config).stock();
    cachedStock = { fingerprint, value, time: now() };
    return value;
  }
  function snapshot(value) {
    if (value.status === "completed" && value.result && value.result.countUnit !== "boosts") {
      try { return { ...value, result: normalizeSolarixResult(value.result, value.input) }; }
      catch { return { ...value, status: "uncertain", result: undefined, message: "The saved SolarixAIO result counts could not be verified. Check its panel before placing another order." }; }
    }
    if (value.status === "running" && !value.providerOrderId && now() - Date.parse(value.startedAt) > 240000) return { ...value, status: "uncertain", message: "The SolarixAIO result was interrupted. Check its panel before placing another order." };
    return value;
  }
  async function read(id) {
    if (!validId(id)) throw fail("Invalid SolarixAIO receipt.");
    const key = receiptKey(id);
    const raw = await load(key);
    if (!raw) throw fail("This SolarixAIO request has not been found. Check its panel before placing another order.", 404);
    const receipt = snapshot(JSON.parse(raw));
    const needsCountRefresh = receipt.status === "completed" && receipt.result && receipt.result.orderId === receipt.providerOrderId
      && !Number.isSafeInteger(receipt.result.successfulAccounts) && receipt.result.boosted < receipt.input.amount;
    if (!receipt.providerOrderId || (!needsCountRefresh && !["running", "uncertain"].includes(receipt.status))
      || now() < (receipt.nextStatusCheckAt ?? 0)) return receipt;
    if (statusChecks.has(id)) return statusChecks.get(id);

    const check = (async () => {
      let next;
      try {
        const result = await client(await credentials()).status(receipt.providerOrderId, receipt.input, receipt.id);
        next = result
          ? { ...receipt, status: "completed", result, message: "SolarixAIO returned the delivery result.", finishedAt: receipt.finishedAt ?? new Date(now()).toISOString() }
          : needsCountRefresh ? { ...receipt, nextStatusCheckAt: now() + statusIntervalMs }
          : { ...receipt, status: "running", message: "SolarixAIO accepted the order and is still processing it.", nextStatusCheckAt: now() + statusIntervalMs };
      } catch (error) {
        const retryable = error?.statusCode === 429 || (error?.statusCode >= 500 && !error?.uncertain);
        next = needsCountRefresh ? { ...receipt, nextStatusCheckAt: now() + 60_000 } : {
          ...receipt,
          status: retryable ? "running" : "uncertain",
          message: error?.expose ? error.message : "Could not check the saved SolarixAIO order.",
          nextStatusCheckAt: now() + (error?.statusCode === 429 ? 60_000 : statusIntervalMs)
        };
      }
      await replace(key, raw, JSON.stringify(next));
      return next;
    })().finally(() => statusChecks.delete(id));
    statusChecks.set(id, check);
    return check;
  }
  async function reconcile(id, value) {
    if (!validId(id)) throw fail("Invalid SolarixAIO receipt.");
    const orderRef = typeof value?.orderRef === "string" ? value.orderRef.trim() : "";
    const providerOrderId = typeof value?.providerOrderId === "string" ? value.providerOrderId.trim() : "";
    if (orderRef !== id) throw fail("The Order Ref from SolarixAIO must match this receipt.", 409);
    if (!validProviderOrderId(providerOrderId)) throw fail("Enter the SolarixAIO Order ID from that order.");

    const key = receiptKey(id);
    const raw = await load(key);
    if (!raw) throw fail("This SolarixAIO receipt could not be found.", 404);
    const receipt = snapshot(JSON.parse(raw));
    if (receipt.id === id && receipt.status === "completed" && receipt.result?.orderId === providerOrderId) return receipt;
    if (receipt.id !== id || receipt.status !== "uncertain" || receipt.providerOrderId || executions.has(id)) {
      throw fail("Only an unconfirmed receipt without a saved SolarixAIO Order ID can be matched.", 409);
    }

    const result = await client(await credentials()).status(providerOrderId, receipt.input, id);
    if (!result) throw fail("SolarixAIO is still processing that order. Check again once it finishes.", 409);
    if (result.boosted !== receipt.input.amount) throw fail("The delivered boost count does not match this order.", 409);

    const next = { ...receipt, status: "completed", providerOrderId, result,
      message: "SolarixAIO confirmed the delivery.", finishedAt: receipt.finishedAt ?? new Date(now()).toISOString() };
    await bindOrder({ key, previous: raw, receipt: next, checkHistory: true });
    return next;
  }
  async function start(value, authorize = () => true, claimIntegrationOrder) {
    if (!validId(value?.requestId)) throw fail("A valid submission ID is required.");
    const input = normalizeSolarixDelivery(value);
    const key = receiptKey(value.requestId);
    const previous = await load(key);
    if (previous) {
      const saved = JSON.parse(previous);
      if (JSON.stringify(saved.input) !== JSON.stringify(input)) throw fail("This submission ID already belongs to another request.", 409);
      return read(value.requestId);
    }
    if (!await authorize(input)) return null;
    const provider = client(await credentials().catch(reason => { throw Object.assign(reason, { code: "solarix_stock_unavailable" }); }));
    const availability = await provider.stock().catch(reason => { throw Object.assign(reason, { code: "solarix_stock_unavailable" }); });
    const available = availability.tiers.find(tier => tier.duration === input.duration)?.boosts ?? 0;
    if (available < input.amount) throw Object.assign(fail("The selected quantity is unavailable in SolarixAIO stock. Refresh stock and try again.", 409), { code: "solarix_insufficient_stock" });
    if (claimIntegrationOrder && !await claimIntegrationOrder()) return null;
    const receipt = { id: value.requestId, input, status: "running", startedAt: new Date(now()).toISOString(), message: "Waiting for SolarixAIO to return the delivery result." };
    const pendingReceipt = JSON.stringify(receipt);
    if (!await claim(key, pendingReceipt)) return start(value, authorize, claimIntegrationOrder);
    const work = (async () => {
      let delivery;
      try { delivery = await provider.submit(input, receipt.id); }
      catch (error) {
        await save(key, JSON.stringify({ ...receipt, status: error?.uncertain ? "uncertain" : "failed",
          message: error?.expose ? error.message : "The SolarixAIO result could not be saved. Check its panel before placing another order.",
          finishedAt: new Date(now()).toISOString() }));
        return;
      } finally {
        cachedStock = null;
      }
      const accepted = { ...receipt, providerOrderId: delivery.orderId };
      const next = delivery.countUnit === "boosts"
        ? { ...accepted, status: "completed", result: delivery, message: "SolarixAIO returned the delivery result.", finishedAt: new Date(now()).toISOString() }
        : { ...accepted, message: "SolarixAIO accepted the order and is still processing it." };
      try { await bindOrder({ key, previous: pendingReceipt, receipt: next }); }
      catch (error) {
        if (error?.statusCode !== 409) throw error;
        await replace(key, pendingReceipt, JSON.stringify({ ...receipt, status: "uncertain", message: error.message }));
        return;
      }
      if (next.status === "completed") return;
      for (let attempt = 0; attempt < 48; attempt++) {
        if ((await read(receipt.id)).status !== "running") return;
        await sleep(statusIntervalMs);
      }
    })();
    executions.set(receipt.id, work);
    void work.catch(() => {}).finally(() => executions.delete(receipt.id));
    return receipt;
  }
  return { config, saveConfig, clearConfig, stock, start, read, reconcile, snapshot, executions,
    startIntegration: (value, claimOrder) => start(value, undefined, claimOrder) };
}

export function registerSolarixRoutes(app, { requireSession, service, authorizeDelivery }) {
  const endpoint = "/api/solarix-aio";
  const route = fn => async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try { await fn(req, res); } catch (error) {
      if (["solarix_stock_unavailable", "solarix_insufficient_stock"].includes(error?.code)) {
        res.status(error.statusCode).json({ message: error.message, code: error.code });
      } else next(error);
    }
  };
  app.get(`${endpoint}/config`, requireSession, route(async (_req, res) => res.json(await service.config())));
  app.put(`${endpoint}/config`, requireSession, route(async (req, res) => res.json(await service.saveConfig(req.body))));
  app.delete(`${endpoint}/config`, requireSession, route(async (_req, res) => { await service.clearConfig(); res.status(204).end(); }));
  app.get(`${endpoint}/stock`, requireSession, route(async (_req, res) => res.json(await service.stock())));
  app.post(`${endpoint}/deliveries`, requireSession, route(async (req, res) => {
    const receipt = await service.start(req.body, input => authorizeDelivery(req, res, input));
    if (receipt) res.status(202).json(receipt);
  }));
  app.get(`${endpoint}/deliveries/:id`, requireSession, route(async (req, res) => res.json(await service.read(req.params.id))));
  app.post(`${endpoint}/deliveries/:id/reconcile`, requireSession, route(async (req, res) => res.json(await service.reconcile(req.params.id, req.body))));
}
