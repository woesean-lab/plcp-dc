import { MACBOOSTS_SERVICE } from "../shared/boost-providers.mjs";
import { MACBOOSTS_MAX_AMOUNT, MACBOOSTS_TYPES } from "../shared/macboosts.mjs";

export const MACBOOSTS_ELDORADO_PROVIDER = Object.freeze({ ...MACBOOSTS_SERVICE, maxAmount: MACBOOSTS_MAX_AMOUNT, boostTypes: MACBOOSTS_TYPES });

export async function macBoostsIntegrationStatus(record, service) {
  const base = { externalId: record.external_id, kind: record.kind, amount: record.amount, uniqid: record.uniqid,
    boostProvider: MACBOOSTS_SERVICE.id, boostStockPool: "regular", added: 0, deliveryMessage: "" };
  const review = { ...base, status: "REVIEW", failureCode: "macboosts_unconfirmed" };
  if (!service) return review;
  let receipt;
  try { receipt = await service.read(record.uniqid); } catch (error) {
    if (error.statusCode === 404 && Date.now() - new Date(record.created_at).getTime() < 60_000) return { ...base, status: "PROCESS" };
    return review;
  }
  if (receipt?.id !== record.uniqid || receipt.input?.amount !== record.amount || !MACBOOSTS_TYPES.includes(receipt.input?.boostType)
    || !Number.isSafeInteger(receipt.added) || receipt.added < 0 || receipt.added > record.amount) return review;
  const progress = { ...base, boostType: receipt.input.boostType, added: receipt.added };
  if (receipt.status === "running") return { ...progress, status: "PROCESS" };
  if (receipt.status === "completed" && receipt.added === record.amount && receipt.orderId) {
    return { ...progress, status: "COMPLETED", deliveryMessage: `✅ Your ${record.amount} boosts have been delivered.` };
  }
  const failureCode = receipt.status === "partial" ? "macboosts_partial" : receipt.status === "failed" ? "macboosts_failed" : "macboosts_unconfirmed";
  return { ...progress, status: "REVIEW", failureCode };
}
