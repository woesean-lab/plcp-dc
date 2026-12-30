import { SOLARIX_SERVICE } from "../shared/boost-providers.mjs";

// Older Pilot plans used "solarix" and remain retired. New plans receive the
// same provider name under a separate ID so legacy jobs cannot become runnable.
export const SOLARIX_ELDORADO_PROVIDER = Object.freeze({ id: "solarix-aio", name: SOLARIX_SERVICE.name });

export async function solarixIntegrationStatus(record, service) {
  const base = {
    externalId: record.external_id, kind: record.kind, amount: record.amount, uniqid: record.uniqid,
    boostProvider: record.state, boostStockPool: "regular", added: 0, deliveryMessage: ""
  };
  const review = (failureCode, added = 0) => ({ ...base, status: "REVIEW", failureCode, added });
  if (!service) return review("solarix_unconfirmed");
  let receipt;
  try { receipt = await service.read(record.uniqid); } catch { return review("solarix_unconfirmed"); }
  if (receipt?.id !== record.uniqid || receipt.input?.amount !== record.amount || !["1m", "3m"].includes(receipt.input?.duration)) return review("solarix_unconfirmed");
  if (receipt.status === "running") return { ...base, status: "PROCESS" };
  if (receipt.status !== "completed") return review(receipt.status === "failed" ? "solarix_failed" : "solarix_unconfirmed");
  const added = receipt.result?.boosted;
  if (receipt.result?.countUnit !== "boosts" || !Number.isSafeInteger(added) || added < 0 || added > record.amount) return review("solarix_unconfirmed");
  if (added !== record.amount) return review(added > 0 ? "solarix_partial" : "solarix_failed", added);
  const duration = receipt.input.duration === "3m" ? "3 months" : "1 month";
  return { ...base, status: "COMPLETED", added, serverId: receipt.result.guildId, deliveryMessage: `✅ Your ${record.amount} boosts (${duration}) have been delivered.` };
}

