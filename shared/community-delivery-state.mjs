// Leaving members is only safe after delivery and replacement have settled.
export function isCommunityDeliverySettled(order) {
  if (!order || !["COMPLETED", "PARTIAL", "ERROR", "TERMINATED", "CANCELLED", "CANCELED"].includes(String(order.status ?? "").trim().toUpperCase())) return false;
  return !Array.isArray(order.communityResults) || !order.communityResults.some((member) =>
    ["queued", "pending", "joining", "replacing", "running", "processing"].includes(String(member?.state ?? "").trim().toLowerCase())
  );
}

// A transfer receipt and its cancelled rows describe the same slots. Subtract
// their union once, retaining the original purchased and delivered quantities.
export function getCommunityRemainingAmount(order, total, added) {
  if (!Number.isFinite(total) || !Number.isFinite(added)) return undefined;
  const cancelled = Array.isArray(order?.communityResults) ? order.communityResults.filter(member =>
    ["cancelled", "canceled"].includes(String(member?.state ?? "").trim().toLowerCase())
  ).length : 0;
  const transferred = Number.isFinite(order?.remainingTransfer?.amount) ? Math.max(0, order.remainingTransfer.amount) : 0;
  return Math.max(0, total - Math.max(0, added) - Math.max(cancelled, transferred));
}
