import { extractBoostStockToken } from "../shared/boost-stock-token.mjs";

const boostUrl = "https://boostspanel.com/api/boost";
const rejectionCodes = new Map([
  [400, new Set(["missing_invite", "invalid_invite", "missing_tokens"])],
  [404, new Set(["invite_not_found", "not_found"])]
]);

function boostResult(boostCount, message, { uncertain = false, rejected = false } = {}) {
  return {
    status: uncertain ? "verifying" : boostCount === 2 ? "joined + boosted" : boostCount === 1 ? "partial" : "error",
    joinStatus: uncertain ? "verifying" : boostCount > 0 ? "joined" : rejected ? "not submitted" : "unknown",
    boostStatus: uncertain ? "verifying" : boostCount === 2 ? "boosted" : boostCount === 1 ? "partial" : "failed",
    boostCount,
    slots: uncertain ? null : boostCount,
    boosted: boostCount === 2,
    boostMessage: message,
    transportUncertain: uncertain
  };
}

// Each request contains one stock account so a partial result is attributable.
// BoostsPanel supplies no task ID or retry key for a submission whose response is lost.
export async function runBoostsPanelBoost(stockLine, invite, fetchResponse = globalThis.fetch) {
  const token = extractBoostStockToken(stockLine);
  if (!token) return boostResult(0, "Could not identify a single Discord token in this stock entry.", { rejected: true });

  const uncertain = () => boostResult(0, "BoostsPanel did not confirm delivery. Verify the result before replacing or returning this account.", { uncertain: true });
  let response, payload;
  try {
    response = await fetchResponse(boostUrl, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(600_000),
      body: JSON.stringify({ invite, tokens: [token] })
    });
    payload = await response.json();
  } catch {
    return uncertain();
  }

  if (!response.ok) {
    if (payload?.ok === false && rejectionCodes.get(response.status)?.has(payload.error)) {
      const result = boostResult(0, "BoostsPanel rejected the invite or account before delivery.", { rejected: true });
      return { ...result, serverBlocked: payload.error !== "missing_tokens" };
    }
    return uncertain();
  }

  const stats = payload?.stats;
  const usedTokens = payload?.used_tokens;
  if (payload?.ok !== true || payload.mode !== "boost" || stats?.submitted !== 1 || ![0, 1, 2].includes(stats.ok)
    || !Array.isArray(usedTokens) || stats.used_tokens !== usedTokens.length || usedTokens.length > 1
    || (usedTokens.length === 1 && usedTokens[0] !== token) || (stats.ok > 0 && usedTokens.length !== 1)) return uncertain();

  return boostResult(stats.ok, `BoostsPanel delivered ${stats.ok}/2 boosts.`);
}
