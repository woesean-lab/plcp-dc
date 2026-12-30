import { blockedMemberStock, readBlockedStock } from "./eldorado-stock-failure.mjs";
import { BOOST_ORDER_SERVICES } from "../shared/boost-providers.mjs";
import { SOLARIX_ELDORADO_PROVIDER, solarixIntegrationStatus } from "./eldorado-integration-solarix.mjs";
import { MACBOOSTS_ELDORADO_PROVIDER, macBoostsIntegrationStatus } from "./eldorado-integration-macboosts.mjs";
import { normalizeSolarixDelivery } from "./solarix-aio.mjs";
import { getCommunitySpeedDescription } from "../shared/community-speed.mjs";
import { ROTATING_DEFAULT_DAYS, ROTATING_MIN_DAYS, ROTATING_MAX_DAYS, getRotatingDurationDays, isValidRotatingDurationDays } from "../shared/rotating-duration.mjs";
import crypto from "node:crypto";
import { ensureEldoradoIntegrationSettings, readEldoradoIntegrationSettings, integrationKeyMatches } from "./eldorado-integration-settings.mjs";

const prefix = "/api/integrations/eldorado";
export async function ensureEldoradoIntegrationStorage(pool) {
  await ensureEldoradoIntegrationSettings(pool);
  await pool.query(`CREATE TABLE IF NOT EXISTS eldorado_integration_orders (external_id TEXT PRIMARY KEY, uniqid TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, amount INTEGER NOT NULL, request_hash TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'creating', error TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
}

export function buildEldoradoDeliveryMessage(order, publicBase) {
  const url = new URL(`/monitor/${encodeURIComponent(order.uniqid)}`, publicBase);
  url.searchParams.set("eldorado", "1");
  const boostPeriod = order.boostStockPool === "rotating" ? `${getRotatingDurationDays(order)} days` : `${order.duration} month${Number(order.duration) > 1 ? "s" : ""}`;
  if (order.provider === "dcord") return [`✅ Your ${order.amount} boosts (${boostPeriod}) have been delivered.`, "", "📊 Order Monitor:", url.toString()].join("\n");
  const experimental = order.joinMethod === "experimental_join";
  const permission = experimental ? "Manage Server, Kick Members, and Create Invite." : "Create Invite.";
  const instructions = order.botInvite ? ["Please add the Members bot to your Discord server so we can begin delivery.", "", `🔑 Required bot permissions: ${permission}`, "", experimental ? "These permissions are mandatory for Experimental Join and must remain enabled until delivery is complete." : "The bot uses Create Invite for this order. You can remove the bot after delivery is complete.", "", "🤖 Add Bot:", order.botInvite, ""] : order.joinMethod === "directly" ? [] : ["✅ The Members bot has already been added to your Discord server.", "", `🔑 Required bot permissions: ${permission}`, "Please keep the bot in the server until delivery is complete.", ""];
  const reactions = Number(order.reactionDailyLimit) > 0 ? ["", "✨ MESSAGE REACTIONS", `Daily limit: ${Number(order.reactionDailyLimit).toLocaleString("en-US")} reactions.`, "Open Reactions on your order monitor and paste a Discord message link to send reactions.", "Available during your support period. Check the order monitor for your 24-hour renewal time.", "Reactions become available after member delivery."] : [];
  return [...instructions, "📊 Order Monitor:", url.toString(), "", "🛡️ CHECK MEMBERS & REPLACEMENT", "If you purchased Online Members, use Check Members during the guarantee period. Offline members can be replaced within the guarantee period.", ...reactions, "", `⚙️ Time between joins: ${getCommunitySpeedDescription(order.speedProfile, order.delay)}`, "Adjust it from the order monitor."].join("\n");
}

export function integrationRequestHash(body) {
  const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
  return crypto.createHash("sha256").update(JSON.stringify(canonical(body))).digest("hex");
}
export function registerEldoradoIntegration(app, { pool, readSettings = () => readEldoradoIntegrationSettings(pool), validateInvite, createMembers, createBoosts, recoverBoost, getCatalog, solarix, macBoosts }) {
  const providerServices = new Map([[SOLARIX_ELDORADO_PROVIDER, solarix], [MACBOOSTS_ELDORADO_PROVIDER, macBoosts]]);
  const boostProviders = [...BOOST_ORDER_SERVICES, ...[...providerServices].filter(([, service]) => service).map(([provider]) => provider)];
  const boostProviderIds = boostProviders.map(service => service.id);
  const checksBoostAge = id => [SOLARIX_ELDORADO_PROVIDER.id, MACBOOSTS_ELDORADO_PROVIDER.id].includes(id);
  const authenticate = async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    const supplied = String(req.headers.authorization || "").replace(/^Bearer /, "");
    if (supplied.length < 32 || supplied.length > 512) return res.status(401).json({ message: "Integration authentication required." });
    try {
      const settings = await readSettings();
      if (!integrationKeyMatches(supplied, settings)) return res.status(401).json({ message: "Integration authentication required." });
      req.eldoradoIntegrationSettings = settings;
      next();
    } catch (error) { next(error); }
  };
  const serialize = async (record, publicBase) => {
    if (record.kind === "boosts" && (record.state === SOLARIX_ELDORADO_PROVIDER.id || record.state === "solarix")) {
      return solarixIntegrationStatus(record, solarix);
    }
    if (record.kind === "boosts" && record.state === MACBOOSTS_ELDORADO_PROVIDER.id) return macBoostsIntegrationStatus(record, macBoosts);
    const stored = await pool.query("SELECT payload FROM tracked_orders WHERE uniqid = $1", [record.uniqid]);
    let order = stored.rows[0]?.payload;
    if (order?.provider === "dcord") order = await recoverBoost(order);
    const base = { externalId: record.external_id, kind: record.kind, amount: record.amount, uniqid: record.uniqid, added: Number(order?.added) || 0, ...(Array.isArray(order?.categoryAllocations) ? { categoryAllocations: order.categoryAllocations.map(item => ({ categoryId: item.categoryId, amount: item.amount })) } : {}) };
    const blocked = !order && readBlockedStock(record);
    if (blocked) return { ...base, status: "INSUFFICIENT_STOCK", failureCode: blocked.code, orderCreated: false, retryable: true, stock: { required: blocked.required, ...(blocked.available !== undefined ? { available: blocked.available } : {}), scope: blocked.scope }, deliveryMessage: "" };
    if (!order) return { ...base, status: "REVIEW", message: record.error || "Order creation is unconfirmed. Review this request before retrying; it will not be submitted twice.", deliveryMessage: "" };
    const matches = Number(order.amount) === record.amount && (record.kind === "boosts" ? order.provider === "dcord" : order.provider === "community");
    if (!matches) return { ...base, status: "REVIEW", message: "Stored order does not match the integration request.", deliveryMessage: "" };
    return { ...base, ...(record.kind === "boosts" ? { boostStockPool: order.boostStockPool || "regular", ...(order.boostStockPool === "rotating" ? { rotatingDurationDays: getRotatingDurationDays(order) } : {}) } : {}), status: String(order.status || "PROCESS"), deliveryMessage: publicBase ? buildEldoradoDeliveryMessage(order, publicBase) : "", serverId: order.serverId };
  };
  app.get(`${prefix}/catalog`, authenticate, async (req, res, next) => {
    try {
      const advertisedProviders = await Promise.all(boostProviders.map(async provider => {
        const service = providerServices.get(provider);
        return service ? { ...provider, configured: Boolean((await service.config().catch(() => null))?.configured) } : provider;
      }));
      res.json({
        ...(await getCatalog()),
        integration: "eldorado-v1",
        capabilities: { categoryAllocations: true, rotatingDurationDays: true, boostProviders: boostProviderIds },
        boostProviders: advertisedProviders,
        publicUrlConfigured: Boolean(req.eldoradoIntegrationSettings.public_base)
      });
    } catch (error) { next(error); }
  });
  app.post(`${prefix}/validate`, authenticate, async (req, res, next) => {
    try {
      const { kind, invite, boostProvider } = req.body || {};
      const checkAgeRestriction = kind === "boosts" && checksBoostAge(boostProvider);
      const validation = await validateInvite({ kind, invite, ...(checkAgeRestriction ? { checkAgeRestriction } : {}) });
      res.json({ ok: true, ...(["closed", "unknown"].includes(validation?.screening) ? { screening: validation.screening } : {}) });
    }
    catch (error) { if (error.code) return res.status(error.statusCode || 400).json({ code: error.code, message: error.message }); next(error); }
  });
  app.get(`${prefix}/orders/:externalId`, authenticate, async (req, res, next) => {
    try {
      const records = await pool.query("SELECT * FROM eldorado_integration_orders WHERE external_id = $1", [String(req.params.externalId)]);
      if (!records.rows.length) return res.status(404).json({ code: "integration_order_not_found", message: "Integration order not found." });
      res.json(await serialize(records.rows[0], req.eldoradoIntegrationSettings.public_base));
    } catch (error) { next(error); }
  });
  app.post(`${prefix}/orders`, authenticate, async (req, res, next) => {
    try {
      const { externalId, kind, invite, amount, settings = {} } = req.body || {};
      if (!/^[a-z0-9-]{8,100}$/i.test(String(externalId)) || !["members", "boosts"].includes(kind) || !Number.isSafeInteger(amount) || amount < 1 || amount > 100000) return res.status(400).json({ message: "A valid external order, service and amount are required." });
      if (kind === "boosts" && settings.boostProvider !== undefined && !boostProviderIds.includes(settings.boostProvider)) return res.status(400).json({ message: "Choose a supported boost provider." });
      const isSolarix = kind === "boosts" && settings.boostProvider === SOLARIX_ELDORADO_PROVIDER.id;
      const isMacBoosts = kind === "boosts" && settings.boostProvider === MACBOOSTS_ELDORADO_PROVIDER.id;
      if (isMacBoosts && (amount > MACBOOSTS_ELDORADO_PROVIDER.maxAmount || !MACBOOSTS_ELDORADO_PROVIDER.boostTypes.includes(settings.boostType)
        || (settings.boostStockPool !== undefined && settings.boostStockPool !== "regular"))) {
        return res.status(400).json({ message: `Choose a MacBoosts package and an amount from 1 to ${MACBOOSTS_ELDORADO_PROVIDER.maxAmount} boosts.` });
      }
      const rotating = kind === "boosts" && settings.boostStockPool === "rotating";
      if (rotating && (Number(settings.duration) !== 1 || settings.boostProvider !== undefined && settings.boostProvider !== "salta7")) return res.status(400).json({ message: "Rotating stock requires Salta7 with a duration in days." });
      const rotatingDurationDays = settings.rotatingDurationDays ?? ROTATING_DEFAULT_DAYS;
      if (rotating && !isValidRotatingDurationDays(rotatingDurationDays)) return res.status(400).json({ message: `Rotating duration must be a whole number between ${ROTATING_MIN_DAYS} and ${ROTATING_MAX_DAYS} days.` });
      let categoryAllocations;
      if (kind === "members" && settings.categoryAllocations !== undefined) {
        const rows = settings.categoryAllocations;
        if (!Array.isArray(rows) || !rows.length || rows.length > 12 || rows.some(item => typeof item?.categoryId !== "string" || !item.categoryId.trim() || item.categoryId.length > 100 || !Number.isSafeInteger(item.amount) || item.amount < 1) || new Set(rows.map(item => item.categoryId.trim())).size !== rows.length || rows.reduce((sum, item) => sum + item.amount, 0) !== amount) return res.status(400).json({ message: "Category amounts must be unique positive integers and equal the order amount." });
        categoryAllocations = rows.map(item => ({ categoryId: item.categoryId.trim(), amount: item.amount }));
      }
      const publicBase = req.eldoradoIntegrationSettings.public_base;
      if (!publicBase) return res.status(503).json({ message: "Save the HTTPS public monitor URL in Settings → plcp-mng integration." });
      const hash = integrationRequestHash({ kind, invite, amount, settings });
      const existing = await pool.query("SELECT * FROM eldorado_integration_orders WHERE external_id = $1", [externalId]);
      if (existing.rows.length) {
        if (existing.rows[0].request_hash !== hash) return res.status(409).json({ message: "This Eldorado order already has a different request. Review the existing order." });
        const previous = await serialize(existing.rows[0], publicBase);
        // Only a definite rejection before an order existed can be resumed.
        // Unknown results and already-persisted orders remain read-only.
        if (previous.status !== "INSUFFICIENT_STOCK" || !readBlockedStock(existing.rows[0])) return res.json(previous);
      }
      let solarixDelivery;
      if (isSolarix) {
        const duration = Number(settings.duration);
        try {
          solarixDelivery = normalizeSolarixDelivery({ invite, amount, duration: [1, 3].includes(duration) ? `${duration}m` : null });
        } catch (error) {
          if (error.statusCode !== 400) throw error;
          return res.status(400).json({ message: error.message });
        }
        if (!(await solarix.config()).configured) return res.status(409).json({ message: "Configure SolarixAIO in PLCP-DC Settings before submitting an order." });
      }
      await validateInvite({ kind, invite, ...(isSolarix || isMacBoosts ? { checkAgeRestriction: true } : {}) });
      const uniqid = existing.rows[0]?.uniqid || crypto.randomUUID();
      const insertClaim = state => pool.query("INSERT INTO eldorado_integration_orders (external_id, uniqid, kind, amount, request_hash, state) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (external_id) DO NOTHING RETURNING *", [externalId, uniqid, kind, amount, hash, state]);
      const respondToConcurrentOrder = async () => {
        const concurrent = await pool.query("SELECT * FROM eldorado_integration_orders WHERE external_id=$1", [externalId]);
        if (concurrent.rows[0].request_hash !== hash) return res.status(409).json({ message: "Concurrent request differs from the existing order." });
        return res.json(await serialize(concurrent.rows[0], publicBase));
      };
      if (isMacBoosts) {
        let claimed;
        await macBoosts.startIntegration({ invite, amount, boostType: settings.boostType, requestId: uniqid }, async () => {
          claimed = (await insertClaim(MACBOOSTS_ELDORADO_PROVIDER.id)).rows[0];
          return Boolean(claimed);
        });
        return claimed ? res.json(await serialize(claimed, publicBase)) : respondToConcurrentOrder();
      }
      const inserted = existing.rows.length
        ? await pool.query("UPDATE eldorado_integration_orders SET state='creating', error='' WHERE external_id=$1 AND state='blocked_stock' AND request_hash=$2 RETURNING *", [externalId, hash])
        : await insertClaim(isSolarix ? SOLARIX_ELDORADO_PROVIDER.id : "creating");
      if (!inserted.rows.length) return respondToConcurrentOrder();
      if (isSolarix) {
        // Only the process that saved the Eldorado claim can start delivery.
        // If the receipt write was interrupted, the existing claim stays reviewable.
        try { await solarix.start({ ...solarixDelivery, requestId: uniqid }); } catch { /* The receipt is the source of delivery status. */ }
        return res.json(await serialize(inserted.rows[0], publicBase));
      }
      // The durable claim is written before stock reservation. A crash cannot
      // submit another paid order; the deterministic uniqid reconciles saves.
      const body = kind === "members" ? {
        id: invite, amount, service: settings.service, categoryId: categoryAllocations?.[0]?.categoryId || settings.categoryId, categoryAllocations,
        delay: settings.delay, speedProfile: settings.speedProfile, joinMethod: settings.joinMethod, directJoinProvider: settings.directJoinProvider,
        durationMonths: settings.durationMonths, reactionLimit: settings.reactionLimit, isEldoradoSale: true,
        autoReplace: settings.autoReplace,
      } : {
        id: invite, amount, duration: settings.duration, boostProvider: settings.boostProvider,
        boostStockPool: settings.boostStockPool,
        ...(rotating ? { rotatingDurationDays } : {}),
        removeTwoFactor: settings.removeTwoFactor, allowMembershipScreening: false, isEldoradoSale: true,
        autoReplace: settings.autoReplace,
      };
      let status = 200, responseBody, thrown;
      const response = { status(code) { status = code; return this; }, json(value) { responseBody = value; return this; } };
      try {
        await (kind === "members" ? createMembers : createBoosts)(Object.assign(Object.create(req), { body, integrationOrderId: uniqid }), response, error => { thrown = error; });
      } catch (error) { thrown = error; }
      let saved = inserted.rows[0];
      if (thrown || status >= 400 || !responseBody?.uniqid) {
        const blocked = blockedMemberStock({ kind, amount, status, body: responseBody, error: thrown, multiCategory: Boolean(categoryAllocations?.length) });
        const actual = blocked ? await pool.query("SELECT payload FROM tracked_orders WHERE uniqid = $1", [uniqid]) : { rows: [] };
        const state = blocked && !actual.rows.length ? "blocked_stock" : "review";
        const error = state === "blocked_stock" ? JSON.stringify(blocked) : "Order creation needs review. Check stock and the saved order before resubmitting.";
        await pool.query("UPDATE eldorado_integration_orders SET state=$2, error=$3 WHERE external_id=$1", [externalId, state, error]);
        saved = { ...saved, state, error };
      } else {
        await pool.query("UPDATE eldorado_integration_orders SET state='created' WHERE external_id=$1", [externalId]);
        saved = { ...saved, state: "created" };
      }
      res.json(await serialize(saved, publicBase));
    } catch (error) { if (error.code && error.statusCode) return res.status(error.statusCode).json({ code: error.code, message: error.message }); next(error); }
  });
}
