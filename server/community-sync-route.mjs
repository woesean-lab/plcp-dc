// Only a proxy endpoint is public. Never persist credentials, URL paths or tokens.
export function describeBotSyncRoute(input, userId, now = new Date()) {
  const mode = ["authorization", "refresh", "reused", "unavailable"].includes(input?.mode) ? input.mode : "unknown";
  const transport = ["proxy", "server", "none"].includes(input?.transport) ? input.transport : "none";
  let endpoint = null;
  if (transport === "proxy") {
    try {
      const url = new URL(input.proxyUrl);
      if (["http:", "https:", "socks4:", "socks5:", "socks5h:"].includes(url.protocol) && url.hostname.length <= 253) endpoint = url.host;
    } catch { /* An invalid endpoint is unavailable, never shown verbatim. */ }
  }
  return { userId, mode, transport, endpoint,
    source: transport === "proxy" ? input?.source === "linked" ? "linked" : "pool" : transport === "server" ? "server" : "none",
    status: "running", updatedAt: now.toISOString() };
}

// Persist facts from a fixed vocabulary, never raw exceptions, response bodies,
// request URLs, headers, tokens or proxy credentials.
export function describeBotSyncPause(error, route, userId, now = new Date(), outcome = "paused") {
  const networkCodes = new Set(["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN", "EPIPE",
    "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "ERR_TLS_CERT_ALTNAME_INVALID", "CERT_HAS_EXPIRED",
    "DEPTH_ZERO_SELF_SIGNED_CERT", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "PROXY_AUTH_FAILED", "PROXY_HANDSHAKE_FAILED",
    "SOCKS_Failure", "SOCKS_NotAllowed", "SOCKS_NetworkUnreachable", "SOCKS_HostUnreachable", "SOCKS_ConnectionRefused", "SOCKS_TTLExpired", "SOCKS_CommandNotSupported", "SOCKS_AddressNotSupported"]);
  const oauthCodes = new Set(["invalid_grant", "invalid_client", "invalid_request", "access_denied", "temporarily_unavailable", "server_error", "invalid_scope", "unsupported_grant_type"]);
  let networkCode;
  let cause = error;
  for (let depth = 0; cause && depth < 5; depth++, cause = cause.cause) {
    if (networkCodes.has(cause.code)) { networkCode = cause.code; break; }
    if (/timed?\s*out|timeout/i.test(String(cause.message ?? ""))) networkCode ||= "ETIMEDOUT";
    if (/socks.*authentication failed|proxy authentication/i.test(String(cause.message ?? ""))) networkCode ||= "PROXY_AUTH_FAILED";
    const socks = String(cause.message ?? "").match(/^Socks5 proxy rejected connection - (Failure|NotAllowed|NetworkUnreachable|HostUnreachable|ConnectionRefused|TTLExpired|CommandNotSupported|AddressNotSupported)\b/i);
    if (socks && networkCodes.has(`SOCKS_${socks[1]}`)) networkCode ||= `SOCKS_${socks[1]}`;
    if (/^Received invalid Socks[45].*handshake/i.test(String(cause.message ?? ""))) networkCode ||= "PROXY_HANDSHAKE_FAILED";
    if (/^Socket closed$/i.test(String(cause.message ?? ""))) networkCode ||= "ECONNRESET";
  }
  const status = Number(error?.syncHttpStatus ?? error?.statusCode);
  const httpStatus = Number.isInteger(status) && status >= 400 && status <= 599 ? status : undefined;
  const rawCode = error?.syncDiscordCode;
  const code = networkCode || (oauthCodes.has(rawCode) ? rawCode : Number.isSafeInteger(rawCode) && rawCode >= 0 && rawCode <= 1_000_000_000 ? String(rawCode) : undefined);
  const retry = Number(error?.syncRetryAfterSeconds);
  const retryAfterSeconds = Number.isFinite(retry) && retry > 0 && retry <= 86400 ? Math.ceil(retry) : undefined;
  const stage = ["oauth_refresh", "oauth_identity", "oauth_exchange", "authorization"].includes(error?.syncStage) ? error.syncStage
    : route?.mode === "refresh" ? "oauth_refresh" : route?.mode === "authorization" ? "authorization" : "unknown";
  const stageLabel = { oauth_refresh: "OAuth token refresh", oauth_identity: "OAuth permission check", oauth_exchange: "OAuth code exchange", authorization: "OAuth authorization", unknown: "Authorization" }[stage];
  const transport = route?.transport === "proxy" ? "proxy" : route?.transport === "server" ? "server" : "none";
  const source = ["proxy_connect", "proxy_connection", "tunnel_connection", "discord_response"].includes(error?.syncErrorSource) ? error.syncErrorSource : "unknown";
  const tunnelStatus = Number(error?.syncProxyTunnelStatus);
  const proxyTunnelStatus = Number.isInteger(tunnelStatus) && tunnelStatus >= 100 && tunnelStatus <= 599 ? tunnelStatus : undefined;
  let kind = "unknown", reason = "The request could not be completed; no recognized HTTP or network code was returned.";
  if (error?.syncConfigurationInvalid) { kind = "configuration"; reason = "The bot or stock configuration is unavailable or changed."; }
  else if (source === "proxy_connect") { kind = httpStatus === 407 ? "proxy_auth" : "proxy_gateway"; reason = httpStatus === 407 ? "The proxy rejected authentication before connecting to Discord." : "The proxy rejected the CONNECT tunnel. The OAuth request did not reach Discord."; }
  else if (source === "discord_response" && httpStatus >= 500) { kind = "upstream"; reason = "The Discord HTTPS endpoint returned an error after the proxy tunnel was established."; }
  else if (source === "proxy_connection") { kind = "connection"; reason = "The proxy connection failed before a tunnel to Discord was established."; }
  else if (source === "tunnel_connection") { kind = "connection"; reason = "The connection failed after the proxy tunnel was established, before a verified HTTPS response."; }
  else if (httpStatus === 429) { kind = "rate_limit"; reason = "Discord rate limited the request."; }
  else if (httpStatus === 407 || code === "PROXY_AUTH_FAILED") { kind = "proxy_auth"; reason = "The proxy rejected authentication."; }
  else if (networkCode?.includes("TIMEOUT") || networkCode === "ETIMEDOUT") { kind = "timeout"; reason = `${transport === "proxy" ? "The account's proxy request" : "The request"} timed out.`; }
  else if (["ENOTFOUND", "EAI_AGAIN"].includes(networkCode)) { kind = "dns"; reason = "The connection hostname could not be resolved."; }
  else if (networkCode) { kind = "connection"; reason = `The ${transport === "proxy" ? "account's proxy " : ""}connection failed.`; }
  else if (httpStatus >= 500) { kind = "upstream"; reason = "The upstream service returned an error."; }
  else if (httpStatus || code) { kind = "oauth"; reason = "The OAuth request was rejected."; }
  else if (error?.syncInvalidResponse) { kind = "oauth"; reason = "Discord returned an incomplete OAuth response."; }
  const facts = [httpStatus ? `HTTP ${httpStatus}` : "", code || ""].filter(Boolean).join(" · ");
  const advice = outcome === "failed" ? "This account was skipped; sync will continue with the next account."
    : kind === "rate_limit" ? retryAfterSeconds ? `Retry after ${retryAfterSeconds}s.` : "Wait before resuming."
    : source === "discord_response" && httpStatus >= 500 ? "Retry later; the proxy tunnel was established."
    : transport === "proxy" && ["proxy_gateway", "proxy_auth", "timeout", "dns", "connection"].includes(kind) ? "Check the account's proxy before resuming." : "Review the connection before resuming.";
  return { userId, kind, stage, transport, ...(httpStatus ? { httpStatus } : {}), ...(code ? { code } : {}),
    source, ...(proxyTunnelStatus ? { proxyTunnelStatus } : {}),
    ...(retryAfterSeconds ? { retryAfterSeconds } : {}), recordedAt: now.toISOString(),
    message: `${stageLabel} ${outcome === "failed" ? "failed" : "paused"}: ${reason}${facts ? ` (${facts})` : ""} ${advice}` };
}

export function describeBotSyncFailure(error, route, userId, now = new Date()) {
  return describeBotSyncPause(error, route, userId, now, "failed");
}
