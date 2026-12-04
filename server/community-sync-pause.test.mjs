import test from "node:test";
import assert from "node:assert/strict";
import { describeBotSyncPause, describeBotSyncFailure } from "./community-sync-route.mjs";

const route = { mode: "refresh", transport: "proxy" };
const user = "123456789012345678";
const now = new Date("2026-12-04T03:00:00Z");

test("skipped account diagnostics retain the cause without instructing a paused job to Resume", () => {
  const result = describeBotSyncFailure({ statusCode: 502, syncErrorSource: "proxy_connect", syncProxyTunnelStatus: 502 }, route, user, now);
  assert.equal(result.kind, "proxy_gateway");
  assert.equal(result.httpStatus, 502);
  assert.match(result.message, /failed:.*CONNECT.*skipped.*next account/);
  assert.doesNotMatch(result.message, /paused:|before resuming|Wait before/);
});

test("pause diagnostics distinguish proxy network failures, HTTP errors and retry delays", () => {
  for (const [code, kind] of [["ETIMEDOUT", "timeout"], ["ECONNRESET", "connection"], ["ECONNREFUSED", "connection"], ["ENOTFOUND", "dns"], ["EAI_AGAIN", "dns"], ["CERT_HAS_EXPIRED", "connection"]]) {
    const error = Object.assign(Error("private wrapper"), { cause: Object.assign(Error("socks5://private-user:private-pass@host:1080?token=private-token"), { code }) });
    const result = describeBotSyncPause(error, route, user, now);
    assert.equal(result.kind, kind);
    assert.equal(result.code, code);
    assert.equal(result.stage, "oauth_refresh");
    assert.equal(result.recordedAt, now.toISOString());
    assert.match(result.message, new RegExp(code));
    assert.doesNotMatch(JSON.stringify(result), /private|socks5|token=/);
  }
  const limited = describeBotSyncPause({ statusCode: 429, syncRetryAfterSeconds: 12.2 }, route, user);
  assert.equal(limited.kind, "rate_limit");
  assert.equal(limited.retryAfterSeconds, 13);
  assert.match(limited.message, /HTTP 429.*Retry after 13s/);
  assert.equal(describeBotSyncPause({ syncHttpStatus: 407 }, route, user).kind, "proxy_auth");
  assert.equal(describeBotSyncPause({ statusCode: 502 }, route, user).kind, "upstream");
  assert.equal(describeBotSyncPause({ syncInvalidResponse: true }, route, user).kind, "oauth");
  for (const [message, code] of [["Socks5 Authentication failed", "PROXY_AUTH_FAILED"], ["Socks5 proxy rejected connection - HostUnreachable", "SOCKS_HostUnreachable"], ["Received invalid Socks5 initial handshake response", "PROXY_HANDSHAKE_FAILED"], ["Socket closed", "ECONNRESET"]]) {
    assert.equal(describeBotSyncPause({ cause: Error(message) }, route, user).code, code);
  }
});

test("untrusted response and exception data cannot enter persisted diagnostics", () => {
  const result = describeBotSyncPause({ message: "Authorization: Bearer access-secret; client_secret=secret; refresh_token=refresh-secret; password=private", stack: "stack-secret",
    syncStage: "https://secret", syncErrorSource: "source-secret", syncProxyTunnelStatus: "status-secret", syncDiscordCode: "code-secret", syncHttpStatus: "bad-secret", syncRetryAfterSeconds: Infinity,
    cause: { code: "password-secret", message: "user:pass@host" } }, route, user, now);
  assert.equal(result.kind, "unknown");
  assert.equal(result.code, undefined);
  assert.equal(result.httpStatus, undefined);
  assert.equal(result.retryAfterSeconds, undefined);
  assert.doesNotMatch(JSON.stringify(result), /secret|password|user:pass|Bearer|https/);
  assert.equal(describeBotSyncPause({ syncDiscordCode: "invalid_grant" }, route, user).code, "invalid_grant");
  assert.equal(describeBotSyncPause({ syncDiscordCode: 50035 }, route, user).code, "50035");
});
