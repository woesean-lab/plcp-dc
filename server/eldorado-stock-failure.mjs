const codes = new Set(["insufficient_stock", "bot_capacity"]);
const integer = value => Number.isSafeInteger(value) && value >= 0 && value <= 100000;
export function blockedMemberStock({ kind, amount, status, body, error, multiCategory = false }) {
  if (kind !== "members" || Number(error?.statusCode || status) !== 409) return null;
  const message = String(error?.message || body?.message || "");
  const shortage = message.match(/^Only (\d+) .{1,200} members are currently available\.$/i);
  const pool = message === "No enabled bot has enough OAuth-authorized stock for this order. Run Sync in Settings > Bots first.";
  const code = shortage || body?.code === "insufficient_stock" ? "insufficient_stock" : pool || body?.code === "bot_capacity" ? "bot_capacity" : null;
  if (!code) return null;
  const available = shortage ? Number(shortage[1]) : body?.available;
  return { version: 1, code, required: amount, ...(integer(available) ? { available } : {}), scope: multiCategory ? "category" : "order" };
}
export function readBlockedStock(record) {
  if (record.state !== "blocked_stock" || record.kind !== "members") return null;
  try {
    const failure = JSON.parse(record.error);
    if (failure.version !== 1 || !codes.has(failure.code) || failure.required !== Number(record.amount) || !integer(failure.required) || failure.required < 1) return null;
    return { required: failure.required, ...(integer(failure.available) ? { available: failure.available } : {}), scope: failure.scope === "category" ? "category" : "order", code: failure.code };
  } catch { return null; }
}
