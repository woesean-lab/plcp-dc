import { MACBOOSTS_MAX_AMOUNT, MACBOOSTS_TYPES, isMacBoostsInviteCode, macBoostsCapacity } from "../shared/macboosts.mjs";

const baseUrl = "https://autodeliver.app";
const trackingOrigins = new Set([baseUrl, "http://142.248.80.127:5968"]);
const configKey = "macboosts_api_key";
export const MACBOOSTS_RECEIPT_PREFIX = "macboosts_delivery_";
const receiptKey = id => MACBOOSTS_RECEIPT_PREFIX + id;
const validReceiptId = id => typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
const validOrderId = id => typeof id === "string" && /^[a-z0-9_-]{1,200}$/i.test(id);
const number = value => typeof value === "number" || (typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value)) ? Number(value) : NaN;
const count = value => typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value)) ? Number(value) : NaN;
const money = value => Number.isFinite(value) && value >= 0 && value <= 1e9;
const error = (message, statusCode = 400, code) => Object.assign(new Error(message), { statusCode, expose: true, code });

function readAccount(data) {
  const balanceUsd = number(data?.credit_balance);
  if (data?.status !== "success" || typeof data.blocked !== "boolean" || typeof data.allow_odd_quantity !== "boolean" || !money(balanceUsd) || !Array.isArray(data.available_boost_types)) {
    throw error("mBoosts did not return valid stock data.", 502);
  }
  const products = data.available_boost_types.filter(row => MACBOOSTS_TYPES.includes(row?.id)).map(row => {
    const pricePerBoost = number(row.price_per_boost), stockBoosts = number(row.stock_boosts);
    const label = typeof row.label === "string" ? row.label.trim() : "";
    if (!label || label.length > 100 || !money(pricePerBoost) || pricePerBoost <= 0 || !Number.isSafeInteger(stockBoosts) || stockBoosts < 0) {
      throw error("mBoosts did not return valid stock data.", 502);
    }
    return { id: row.id, label, stockBoosts, pricePerBoost };
  });
  if (new Set(products.map(product => product.id)).size !== products.length) throw error("mBoosts returned duplicate stock options.", 502);
  return { configured: true, blocked: data.blocked, allowOddQuantity: data.allow_odd_quantity, balanceUsd, products };
}

function readOrderId(data) {
  if (data?.status === "success" && validOrderId(data.order_id)) return data.order_id;
  const link = typeof data === "string" && data.match(/^Your order is being processed\.\s*Track it here:\s*(\S+)\s*$/i)?.[1];
  if (link) {
    const url = URL.parse(link);
    const id = url?.searchParams.get("orderid");
    if (trackingOrigins.has(url?.origin) && url.pathname === "/api/status" && !url.username && !url.password && !url.hash && url.searchParams.size === 1 && validOrderId(id)) return id;
  }
  throw error("mBoosts did not confirm an order reference.", 502);
}

function createClient(key, transport) {
  async function request(path, { body, authenticated = true } = {}) {
    const url = new URL(path, baseUrl);
    if (authenticated) url.searchParams.set("key", key);
    let response, data;
    try {
      response = await transport(url, { method: body ? "POST" : "GET", redirect: "error", credentials: "omit",
        headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20_000) });
      data = await response.json();
    } catch { throw error("mBoosts did not return a readable response.", 502); }
    if (!response.ok) {
      if (body && response.status === 400 && data?.status === "error" && data.message === "Invalid or expired invite link") throw error("mBoosts rejected the Discord invite.", 400, "invalid_invite");
      if (!body && [401, 403].includes(response.status)) throw error("mBoosts rejected the API key.", 400);
      throw error("mBoosts is temporarily unavailable.", 502);
    }
    return data;
  }
  return {
    account: async () => readAccount(await request("/api/reseller")),
    submit: async ({ boostType, amount, invite }) => readOrderId(await request("/api/reseller", {
      body: { boost_type: boostType, boost_amount: amount, server_link: invite }
    })),
    order: async id => {
      const data = await request(`/api/status/${encodeURIComponent(id)}`, { authenticated: false });
      return data?.status === "success" ? data.order : null;
    }
  };
}

function deliveryResult(receipt, remote, extractInvite, now) {
  const { orderId, input } = receipt;
  const progress = typeof remote?.amount === "string" && remote.amount.match(/^(\d+)\/(\d+)$/);
  const added = count(remote?.success), failed = count(remote?.failed);
  if (remote?.id !== orderId || remote?.boostType !== input.boostType || extractInvite(remote?.serverLink) !== input.invite
    || !progress || Number(progress[2]) !== input.amount || Number(progress[1]) !== added
    || !Number.isSafeInteger(added) || added < 0 || !Number.isSafeInteger(failed) || failed < 0 || added + failed > input.amount) {
    return { ...receipt, status: "uncertain", message: "mBoosts returned a result that could not be matched to this order." };
  }
  const result = { ...receipt, added, failed };
  const status = typeof remote.status === "string" ? remote.status.trim().toLowerCase() : "";
  if (["processing", "pending", "queued", "running", "created", "waiting", "in_progress"].includes(status)) return result;
  if (status === "completed" && added === input.amount) return { ...result, status: "completed", message: "All requested boosts were delivered." };
  if (["completed", "partial", "failed", "cancelled", "canceled", "error"].includes(status) && added + failed === input.amount) {
    return { ...result, status: added > 0 ? "partial" : "failed", message: `${added} of ${input.amount} boosts delivered.` };
  }
  if (["completed", "partial"].includes(status) && now - Date.parse(receipt.acceptedAt) < 120_000) return result;
  return { ...result, status: "uncertain", message: "mBoosts has not confirmed the full delivery result." };
}

export function createMacBoostsService({ load, save, claim, remove, replace = async (key, previous, next) => {
  if (await load(key) === previous) await save(key, next);
}, extractInvite, fetch: transport = globalThis.fetch, now = Date.now }) {
  const executions = new Map();
  const statusChecks = new Map();
  async function config() { return { configured: Boolean(await load(configKey)) }; }
  async function saveConfig(input) {
    const key = typeof input?.apiKey === "string" ? input.apiKey.trim() : "";
    if (!/^RSL-[a-z0-9_-]{4,2000}$/i.test(key)) throw error("Enter a valid mBoosts API key.");
    await createClient(key, transport).account();
    await save(configKey, key);
    return { configured: true };
  }
  async function stock() {
    const key = await load(configKey);
    if (!key) return { configured: false, products: [] };
    return { ...(await createClient(key, transport).account()), checkedAt: new Date(now()).toISOString() };
  }
  function snapshot({ observation, ...receipt }) {
    if (receipt.status === "running" && !receipt.orderId && now() - Date.parse(receipt.startedAt) > 60_000) {
      return { ...receipt, status: "uncertain", message: "mBoosts did not confirm an order reference. Check the provider before placing another order." };
    }
    return observation ? { ...receipt, ...observation } : receipt;
  }
  async function read(id) {
    if (!validReceiptId(id)) throw error("Invalid mBoosts receipt.");
    const raw = await load(receiptKey(id));
    if (!raw) throw error("mBoosts receipt could not be found.", 404);
    const { observation, ...receipt } = JSON.parse(raw);
    const saved = snapshot({ ...receipt, observation });
    if (receipt.status !== "running" || !receipt.orderId) return saved;
    if (statusChecks.has(id)) return statusChecks.get(id);

    const check = (async () => {
      let result;
      try {
        const remote = await createClient(null, transport).order(receipt.orderId);
        result = deliveryResult(receipt, remote, extractInvite, now());
      } catch { return { ...saved, message: "The mBoosts status check did not finish. Checking the same order again." }; }
      const observed = { status: result.status, added: result.added, failed: result.failed, message: result.message };
      if (["running", "partial", "failed", "completed"].includes(result.status) && JSON.stringify(observed) !== JSON.stringify(observation)) {
        // Reseller results can still move from partial to completed.
        const next = result.status === "completed" ? result : { ...receipt, observation: observed };
        await replace(receiptKey(id), raw, JSON.stringify(next));
      }
      return result;
    })().finally(() => statusChecks.delete(id));
    statusChecks.set(id, check);
    return check;
  }
  async function startDelivery(value, authorize, claimIntegrationOrder) {
    const id = value?.requestId, amount = value?.amount, boostType = value?.boostType;
    const invite = extractInvite(value?.invite), pricePerBoost = value?.pricePerBoost;
    if (!validReceiptId(id) || !MACBOOSTS_TYPES.includes(boostType) || !Number.isSafeInteger(amount) || amount < 1 || amount > MACBOOSTS_MAX_AMOUNT
      || !isMacBoostsInviteCode(invite) || (!claimIntegrationOrder && (!money(pricePerBoost) || pricePerBoost <= 0))) {
      throw error(`Choose an mBoosts package, a Discord invite and 1 to ${MACBOOSTS_MAX_AMOUNT} boosts.`);
    }
    const existing = await load(receiptKey(id));
    if (existing) {
      const { input } = JSON.parse(existing);
      if (input.invite !== invite || input.amount !== amount || input.boostType !== boostType || (!claimIntegrationOrder && input.pricePerBoost !== pricePerBoost)) {
        throw error("This mBoosts request ID belongs to a different order.", 409);
      }
      return read(id);
    }
    const key = await load(configKey);
    if (!key) throw error("Configure mBoosts in Settings → Connections.", 409);
    if (authorize && !await authorize({ invite, amount, boostType, pricePerBoost })) return null;
    const client = createClient(key, transport);
    const account = await client.account().catch(reason => { throw error(reason.message, reason.statusCode, "macboosts_stock_unavailable"); });
    const product = account.products.find(item => item.id === boostType);
    if (account.blocked) throw error("The mBoosts reseller account is blocked.", 409);
    if (!product || (!claimIntegrationOrder && pricePerBoost !== product.pricePerBoost)) throw error("The mBoosts package or price changed. Refresh stock and check the order again.", 409);
    if ((!account.allowOddQuantity && amount % 2) || amount > macBoostsCapacity(product.stockBoosts, account.allowOddQuantity)) throw error("The selected quantity is unavailable in mBoosts stock.", 409);
    if (amount * product.pricePerBoost > account.balanceUsd + 1e-8) throw error("The mBoosts balance is too low for this order.", 409);

    // The integration uses the current reseller price and claims the external ID
    // only after preflight succeeds. The receipt claim guards the provider POST.
    if (claimIntegrationOrder && !await claimIntegrationOrder()) return null;
    const input = { invite, amount, boostType, pricePerBoost: product.pricePerBoost };
    const receipt = { id, input, itemLabel: product.label, added: 0, failed: 0, status: "running",
      message: "Waiting for mBoosts to confirm the order.", startedAt: new Date(now()).toISOString() };
    if (!await claim(receiptKey(id), JSON.stringify(receipt))) return startDelivery(value, authorize, claimIntegrationOrder);
    const execution = (async () => {
      let result;
      try {
        const orderId = await client.submit(input);
        result = { ...receipt, orderId, acceptedAt: new Date(now()).toISOString(), message: "mBoosts accepted the order." };
      } catch (reason) {
        result = reason?.code === "invalid_invite" ? { ...receipt, status: "failed", message: "mBoosts rejected the Discord invite." }
          : { ...receipt, status: "uncertain", message: "mBoosts did not confirm the purchase. Check its panel before placing another order." };
      }
      await save(receiptKey(id), JSON.stringify(result));
    })();
    executions.set(id, execution);
    void execution.catch(() => {}).finally(() => executions.delete(id));
    return receipt;
  }
  return { config, saveConfig, clearConfig: () => remove(configKey), stock, read, snapshot, executions,
    start: (value, authorize) => startDelivery(value, authorize),
    startIntegration: (value, claimOrder) => startDelivery(value, null, claimOrder) };
}

export function registerMacBoostsRoutes(app, { requireSession, service, authorizeDelivery }) {
  const prefix = "/api/macboosts";
  const route = action => async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try { await action(req, res); } catch (error) {
      if (error?.code === "macboosts_stock_unavailable") {
        res.status(error.statusCode).json({ message: error.message, code: error.code });
      } else next(error);
    }
  };
  app.get(`${prefix}/config`, requireSession, route(async (_req, res) => res.json(await service.config())));
  app.put(`${prefix}/config`, requireSession, route(async (req, res) => res.json(await service.saveConfig(req.body))));
  app.delete(`${prefix}/config`, requireSession, route(async (_req, res) => { await service.clearConfig(); res.status(204).end(); }));
  app.get(`${prefix}/stock`, requireSession, route(async (_req, res) => res.json(await service.stock())));
  app.post(`${prefix}/deliveries`, requireSession, route(async (req, res) => {
    const receipt = await service.start(req.body, input => authorizeDelivery(req, res, input));
    if (receipt) res.status(202).json(receipt);
  }));
  app.get(`${prefix}/deliveries/:id`, requireSession, route(async (req, res) => res.json(await service.read(req.params.id))));
}
