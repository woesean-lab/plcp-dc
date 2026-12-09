import crypto from "node:crypto";
import { describeBotSyncPause } from "./community-sync-route.mjs";

const authorizationFailure = (message, facts = {}) => Object.assign(new Error(message), { statusCode: 409, stockAuthSafeMessage: true, ...facts });

function exposeAuthorizationFailure(error, stage) {
  const gatewayCloseCode = stage === "gateway"
    ? String(error?.message ?? "").match(/^Gateway session fallback closed before READY \(code (\d{4})\)\.$/)?.[1] : undefined;
  // statusCode is our API status, not necessarily an upstream HTTP response.
  const diagnostic = describeBotSyncPause({ ...error, statusCode: undefined, message: error?.message, cause: error?.cause }, { mode: "authorization", transport: "proxy" }, null);
  const label = { gateway: "Gateway connection", identity: "Account identity check", authorization: "Discord OAuth authorization",
    exchange: "OAuth code exchange", verification: "OAuth permission check" }[stage];
  let reason = "No recognized HTTP or network error code was returned. Check the server logs for this attempt.";
  if (error?.stockAuthSafeMessage === true) reason = error.message;
  else if (diagnostic.kind === "proxy_auth") reason = "The proxy rejected authentication. Check its username and password.";
  else if (diagnostic.code === "ETIMEDOUT" || diagnostic.code?.includes("TIMEOUT")) reason = "The account's proxy request timed out. Check the proxy connection.";
  else if (diagnostic.kind === "dns" || ["ENOTFOUND", "EAI_AGAIN"].includes(diagnostic.code)) reason = "The connection hostname could not be resolved. Check the proxy address and DNS.";
  else if (diagnostic.source === "proxy_connect") reason = "The proxy rejected the CONNECT tunnel; the request did not reach Discord.";
  else if (diagnostic.source === "proxy_connection") reason = "The connection to the account's proxy failed before reaching Discord.";
  else if (diagnostic.source === "tunnel_connection") reason = "The connection failed after the proxy tunnel opened, before a verified Discord response.";
  else if (diagnostic.kind === "rate_limit") reason = "Discord rate limited the request. Wait before retrying.";
  else if (diagnostic.source === "discord_response" && diagnostic.httpStatus >= 500) reason = "Discord returned a server error after the proxy tunnel opened. Retry later.";
  else if (diagnostic.kind === "upstream") reason = "An upstream service returned a server error. Retry later.";
  else if (diagnostic.kind === "connection") reason = "The account's proxy connection failed. Check its connection settings.";
  else if (stage === "exchange" && diagnostic.code === "invalid_client") reason = "Discord rejected the bot's OAuth credentials. Check the client ID and client secret.";
  else if (stage === "exchange" && diagnostic.code === "invalid_grant") reason = "Discord rejected the authorization code. Check the redirect URI and retry authorization.";
  else if (stage === "exchange" && error?.syncInvalidResponse) reason = "Discord returned an incomplete OAuth response; access token, refresh token or expiry is missing.";
  else if (stage === "gateway" && diagnostic.httpStatus) reason = "The Gateway WebSocket upgrade was rejected. Check the proxy and Gateway availability.";
  else if (diagnostic.httpStatus || diagnostic.code) reason = "Discord rejected the request. Review the HTTP and Discord codes below.";
  else if (stage === "gateway") {
    if (gatewayCloseCode) reason = `Discord closed the Gateway before READY (Gateway ${gatewayCloseCode}).${gatewayCloseCode === "4004" ? " The account token was rejected." : ""}`;
    else if (error?.message === "Discord rejected the temporary Gateway session.") reason = "Discord rejected the temporary Gateway session before authorization.";
  }
  const facts = [diagnostic.httpStatus ? `HTTP ${diagnostic.httpStatus}` : "", diagnostic.code ? `Code ${diagnostic.code}` : "",
    diagnostic.proxyTunnelStatus ? `Proxy CONNECT ${diagnostic.proxyTunnelStatus}` : "",
    diagnostic.retryAfterSeconds ? `Retry after ${diagnostic.retryAfterSeconds}s` : ""].filter(Boolean).join(" · ");
  // Authentication rejection is a client error, not a 502 that an edge proxy may replace.
  const status = gatewayCloseCode === "4004" ? 401 : error?.statusCode;
  return Object.assign(new Error(`${label} failed: ${reason}${facts ? ` (${facts})` : ""}`, { cause: error }), {
    statusCode: diagnostic.httpStatus === 429 ? 429 : Number.isInteger(status) && status >= 400 && status <= 599 ? status : 502, expose: true,
    syncStage: stage === "exchange" ? "oauth_exchange" : stage === "verification" ? "oauth_identity" : "authorization",
    syncHttpStatus: diagnostic.httpStatus, syncErrorSource: diagnostic.source, syncProxyTunnelStatus: diagnostic.proxyTunnelStatus,
    syncDiscordCode: /^\d+$/.test(diagnostic.code ?? "") ? Number(diagnostic.code) : diagnostic.code,
    syncRetryAfterSeconds: diagnostic.retryAfterSeconds, syncInvalidResponse: error?.syncInvalidResponse === true,
    ...(gatewayCloseCode ? { syncGatewayCloseCode: Number(gatewayCloseCode) } : {})
  });
}

export function onlinerAuthorizationRouteKey(token, proxyUrl) {
  return crypto.createHash("sha256").update(token + "\0" + proxyUrl).digest("hex");
}

export function getReusableAuthorizationGatewayUser(account, proxyUrl, runtime, worker, now = Date.now()) {
  const heartbeat = new Date(worker?.heartbeat_at ?? 0).getTime();
  if (!account || !proxyUrl || worker?.status !== "online" || !Number.isFinite(heartbeat) || heartbeat < now - 15_000 || heartbeat > now + 5_000) return null;
  if (runtime?.connectionState !== "connected" || runtime.authorizationRouteKey !== onlinerAuthorizationRouteKey(account.botToken, proxyUrl)) return null;
  const userId = String(runtime.bot?.id ?? "");
  if (!/^\d{17,20}$/.test(userId) || (account.discordUserId && String(account.discordUserId) !== userId)) return null;
  return runtime.bot;
}

// Every REST step uses the chosen account proxy. No direct transport fallback.
export async function authorizeCommunityStockAccount({ config, accountToken, proxyUrl, onlinerAccount, redirectUri, gatewayBeforeAuth = true }, {
  normalizeProxy, withGatewaySession, getConnectedGatewayUser, requestThroughProxy, exchangeCode
}) {
  const proxy = normalizeProxy(proxyUrl);
  if (!proxy) throw Object.assign(new Error("Add an available proxy to the Onliner proxy pool before authorizing accounts."), { statusCode: 409 });
  let stage = gatewayBeforeAuth ? "gateway" : "identity";
  const authorize = async (gatewayUser) => {
    const gatewayUserId = String(gatewayUser?.id ?? "");
    if (gatewayBeforeAuth && !/^\d{17,20}$/.test(gatewayUserId)) throw authorizationFailure("The Onliner Gateway did not return a valid account identity.");
    stage = "identity";
    const accountIdentity = await requestThroughProxy("users/@me", proxy, { headers: { Authorization: accountToken } });
    if (!accountIdentity.response.ok) {
      const status = accountIdentity.response.status;
      throw authorizationFailure(status === 429
        ? "Discord is rate limiting account checks. Try again shortly."
        : status === 401 ? "Discord rejected this account token. Check that it is current and valid."
        : "Discord refused the account identity check.", {
          statusCode: status === 429 ? 429 : status === 401 ? 401 : status >= 500 || status === 407 ? 502 : 409,
          syncHttpStatus: status, syncErrorSource: accountIdentity.response.syncErrorSource,
          syncProxyTunnelStatus: accountIdentity.response.syncProxyTunnelStatus, syncDiscordCode: accountIdentity.payload?.code,
          syncRetryAfterSeconds: accountIdentity.payload?.retry_after,
          stockAuthSafeMessage: status === 401 || status === 403 || status === 429
        });
    }
    const discordUserId = String(accountIdentity.payload?.id ?? "");
    if (!/^\d{17,20}$/.test(discordUserId)) throw authorizationFailure("Discord did not return a valid account identity.");
    if (gatewayBeforeAuth && discordUserId !== gatewayUserId) throw authorizationFailure("The REST account identity does not match the Onliner Gateway account.");
    const query = new URLSearchParams({ client_id: config.clientId, response_type: "code", redirect_uri: redirectUri, scope: "identify guilds.join" });
    stage = "authorization";
    const authorization = await requestThroughProxy("oauth2/authorize?" + query.toString(), proxy, {
      method: "POST", headers: { Authorization: accountToken, "Content-Type": "application/json" },
      body: JSON.stringify({ authorize: true, permissions: "0" })
    });
    if (!authorization.response.ok) {
      const status = authorization.response.status;
      throw authorizationFailure(status === 401 ? "Discord rejected this account token." : status === 429 ? "Discord is rate limiting OAuth authorizations. Try again shortly."
        : "Discord rejected the application authorization.", { statusCode: status === 429 ? 429 : status >= 500 || status === 407 ? 502 : 409,
        stockAuthSafeMessage: status === 401 || status === 429,
        syncStage: "authorization", syncHttpStatus: status, syncErrorSource: authorization.response.syncErrorSource,
        syncProxyTunnelStatus: authorization.response.syncProxyTunnelStatus, syncDiscordCode: authorization.payload?.code, syncRetryAfterSeconds: authorization.payload?.retry_after });
    }
    let code = "";
    try { code = new URL(String(authorization.payload?.location ?? ""), redirectUri).searchParams.get("code") ?? ""; } catch {}
    if (!code) throw authorizationFailure("Discord did not return an OAuth authorization code. The account may require additional verification or consent.");
    stage = "exchange";
    const oauth = await exchangeCode(config, code, redirectUri, proxy);
    stage = "verification";
    const oauthIdentity = await requestThroughProxy("oauth2/@me", proxy, { headers: { Authorization: "Bearer " + oauth.accessToken } });
    const scopes = Array.isArray(oauthIdentity.payload?.scopes) ? oauthIdentity.payload.scopes.map(String) : [];
    if (!oauthIdentity.response.ok || String(oauthIdentity.payload?.user?.id ?? "") !== discordUserId || !scopes.includes("guilds.join")) {
      throw authorizationFailure("The new OAuth authorization could not be verified with the required guilds.join permission.", {
        statusCode: 502, syncHttpStatus: oauthIdentity.response.ok ? undefined : oauthIdentity.response.status,
        syncErrorSource: oauthIdentity.response.syncErrorSource, syncProxyTunnelStatus: oauthIdentity.response.syncProxyTunnelStatus,
        syncDiscordCode: oauthIdentity.payload?.code, syncRetryAfterSeconds: oauthIdentity.payload?.retry_after,
        stockAuthSafeMessage: oauthIdentity.response.ok
      });
    }
    return { accountIdentity, oauth, discordUserId, oauthIdentity: oauthIdentity.payload };
  };
  try {
    if (!gatewayBeforeAuth) return await authorize(null);
    const connectedUser = await getConnectedGatewayUser(onlinerAccount, proxy);
    if (connectedUser) return await authorize(connectedUser);
    return await withGatewaySession({ id: onlinerAccount?.discordUserId || null, token: accountToken, proxyUrl: proxy, onlinerAccountId: onlinerAccount?.id ?? null }, authorize);
  } catch (error) {
    throw exposeAuthorizationFailure(error, stage);
  }
}

// Reserve dedicated proxies while assigned; remove them with their last profile.
export function pruneStockAuthProxyPool(config, accounts) {
  const pool = config.proxyPool ?? [];
  const managed = new Set(config.stockAuthProxyPool ?? []);
  const used = new Set(accounts.map(account => account.proxyUrl));
  return {
    proxyPool: pool.filter(proxy => !managed.has(proxy) || used.has(proxy)),
    stockAuthProxyPool: [...managed].filter(proxy => pool.includes(proxy) && used.has(proxy))
  };
}

export function validateStockAuthProxy(config, token, proxy) {
  if (config.accounts.some(account => account.botToken !== token && account.proxyUrl === proxy)) {
    throw Object.assign(new Error("This auth proxy is already assigned to another Onliner account. Use one proxy per account."), { statusCode: 409 });
  }
  if (!config.proxyPool.includes(proxy) && config.proxyPool.length >= 10_000) {
    throw Object.assign(new Error("The Onliner proxy pool is full. Remove a proxy before adding this account."), { statusCode: 409 });
  }
}
