import { SOLARIX_RECEIPT_PREFIX } from "./solarix-aio.mjs";
import { MACBOOSTS_RECEIPT_PREFIX } from "./macboosts.mjs";
import { SOLARIX_ELDORADO_PROVIDER } from "./eldorado-integration-solarix.mjs";
import { MACBOOSTS_ELDORADO_PROVIDER } from "./eldorado-integration-macboosts.mjs";
import { MACBOOSTS_SERVICE, SOLARIX_SERVICE } from "../shared/boost-providers.mjs";
import { MACBOOSTS_TYPES } from "../shared/macboosts.mjs";

const receiptId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const macPackages = { "1m": "1 Month", "3m": "3 Months", "2weeks": "2 Weeks", serverboost: "Server Boosts" };

function summarizeReceipt(receipt, uniqid, provider) {
  const { input, result } = receipt;
  if (receipt.id !== uniqid || !Number.isSafeInteger(input?.amount) || input.amount < 1
    || !Number.isFinite(Date.parse(receipt.startedAt))) return null;

  const solarix = provider === SOLARIX_SERVICE.id;
  const packageLabel = solarix
    ? { "1m": "1 Month", "3m": "3 Months" }[input.duration]
    : MACBOOSTS_TYPES.includes(input.boostType) ? macPackages[input.boostType] : null;
  if (typeof packageLabel !== "string") return null;

  const count = solarix ? result?.boosted : receipt.added;
  const added = Number.isSafeInteger(count) && count >= 0 && count <= input.amount ? count : 0;
  const status = receipt.status === "completed"
    ? added === input.amount ? "COMPLETED" : added > 0 ? "PARTIAL" : "FAILED"
    : { running: "PROCESS", partial: "PARTIAL", failed: "FAILED" }[receipt.status] ?? "REVIEW";
  return { uniqid, createdAt: receipt.startedAt, amount: input.amount, added, status, externalBoost: { provider, packageLabel } };
}

export function createExternalBoostOrders({ pool, decrypt, solarix, macBoosts, normalizeGuildName }) {
  function sourceFor(state) {
    if ([SOLARIX_ELDORADO_PROVIDER.id, SOLARIX_SERVICE.id].includes(state)) return { provider: SOLARIX_SERVICE.id, service: solarix };
    if (state === MACBOOSTS_ELDORADO_PROVIDER.id) return { provider: MACBOOSTS_SERVICE.id, service: macBoosts };
    return null;
  }

  async function list() {
    const { rows } = await pool.query(`
      WITH receipts AS (
        SELECT setting_key, encrypted_value,
          CASE WHEN starts_with(setting_key, $1) THEN substr(setting_key, length($1) + 1)
            ELSE substr(setting_key, length($2) + 1) END AS uniqid
        FROM app_settings
        WHERE starts_with(setting_key, $1) OR starts_with(setting_key, $2)
      )
      SELECT receipts.*, integration.external_id, integration.amount, integration.state
      FROM receipts
      LEFT JOIN eldorado_integration_orders integration ON integration.uniqid = receipts.uniqid AND integration.kind = 'boosts'
    `, [SOLARIX_RECEIPT_PREFIX, MACBOOSTS_RECEIPT_PREFIX]);
    return rows.flatMap(row => {
      if (!receiptId.test(row.uniqid)) return [];
      const isSolarix = row.setting_key.startsWith(SOLARIX_RECEIPT_PREFIX);
      const provider = isSolarix ? SOLARIX_SERVICE.id : MACBOOSTS_SERVICE.id;
      const service = isSolarix ? solarix : macBoosts;
      let receipt;
      try { receipt = service.snapshot(JSON.parse(decrypt(row.encrypted_value))); }
      catch { return []; }
      if (!receipt) return [];
      const order = summarizeReceipt(receipt, row.uniqid, provider);
      if (!order) return [];
      const externalId = sourceFor(row.state)?.provider === provider && row.amount === order.amount ? row.external_id : undefined;
      return [{
        ...order,
        serverName: isSolarix ? normalizeGuildName(receipt.result?.guildName) : undefined,
        serverInvite: receipt.input.invite,
        externalBoost: { ...order.externalBoost, externalId }
      }];
    });
  }

  async function readPublic(uniqid) {
    if (!receiptId.test(uniqid)) return null;
    const { rows: [record] } = await pool.query(
      "SELECT amount, state FROM eldorado_integration_orders WHERE uniqid = $1 AND kind = 'boosts'", [uniqid]
    );
    const source = sourceFor(record?.state);
    if (!source) return null;
    try {
      const receipt = await source.service.read(uniqid);
      if (!receipt || record.amount !== receipt.input?.amount) return null;
      const order = summarizeReceipt(receipt, uniqid, source.provider);
      return order ? { ...order, externalBoost: { packageLabel: order.externalBoost.packageLabel }, isEldoradoSale: true } : null;
    } catch (error) {
      if (error.statusCode === 404) return null;
      throw error;
    }
  }

  return { list, readPublic };
}
