// Reuse is safe only after the previous attempt definitively delivered no boosts.
export function isSettledZeroBoostResult(result) {
  if (!result || typeof result !== "object" || Array.isArray(result)) return false;
  if (result.boosted || result.boost || [result.boostCount, result.slots].some(value => Number(value) > 0)) return false;
  if (result.taskPending || result.transportUncertain) return false;
  const status = String(result.status ?? "").trim().toLowerCase();
  if (!status || ["queued", "joining", "processing", "verifying", "pending", "running", "waiting"].includes(status)) return false;
  return !["running", "pending", "queued"].includes(String(result.dcordTaskStatus ?? "").toLowerCase());
}

export function canRetrySalta7BoostResult(result) {
  return isSettledZeroBoostResult(result) && !result.returnedToStock && String(result.status).trim().toLowerCase() !== "returned";
}
