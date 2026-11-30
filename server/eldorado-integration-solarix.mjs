// Adapt the existing durable Solarix receipts. This module never submits an order.
export async function solarixIntegrationStatus(record, service) {
  const base = { externalId: record.external_id, kind: record.kind, amount: record.amount, uniqid: record.uniqid, boostProvider: "solarix", added: 0, deliveryMessage: "" };
  const review = (failureCode, added = 0) => ({ ...base, status: "REVIEW", failureCode, added });
  if (!service) return review("solarix_unconfirmed");
  let receipt;
  try { receipt = await service.read(record.uniqid); } catch { return review("solarix_unconfirmed"); }
  if (receipt?.id !== record.uniqid || receipt.input?.amount !== record.amount || !["1m", "3m"].includes(receipt.input?.duration)) return review("solarix_unconfirmed");
  if (receipt.status === "running") return { ...base, status: "PROCESS" };
  if (receipt.status !== "completed") return review(receipt.status === "failed" ? "solarix_failed" : "solarix_unconfirmed");
  const added = receipt.result?.boosted;
  if (receipt.result?.countUnit !== "boosts" || !Number.isSafeInteger(added) || added < 0 || added > record.amount) return review("solarix_unconfirmed");
  if (added !== record.amount) return review("solarix_partial", added);
  return { ...base, status: "COMPLETED", added, serverId: receipt.result.guildId, deliveryMessage: `✅ Your ${record.amount} boosts (${receipt.input.duration === "3m" ? "3 months" : "1 month"}) have been delivered.` };
}
