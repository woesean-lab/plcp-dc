import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import http from "node:http";
import https from "node:https";
import { EventEmitter } from "node:events";
import { HttpsProxyAgent } from "https-proxy-agent";
import ts from "typescript";
import { describeBotSyncPause } from "./community-sync-route.mjs";

const ast = ts.createSourceFile("index.mjs", fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const code = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === "requestDiscordThroughProxy").getText(ast);
function transport(implementation = https) {
  const health = [];
  const scope = { URL, Buffer, https: implementation, discordApiBase: "https://discord.invalid/api/v10",
    normalizeDiscordOnlinerProxyUrl: value => value, createDiscordOnlinerProxyAgent: value => new HttpsProxyAgent(value),
    recordDiscordOnlinerProxyHealth: (_proxy, value) => health.push(value) };
  vm.runInNewContext(code, scope);
  return { run: scope.requestDiscordThroughProxy, health };
}

test("a real HTTP proxy's CONNECT 502 is identified as a proxy failure before OAuth reaches Discord", async () => {
  const requests = [];
  const proxy = http.createServer();
  proxy.on("connect", (req, socket) => {
    requests.push({ method: req.method, url: req.url });
    socket.end("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
  });
  await new Promise(resolve => proxy.listen(0, "127.0.0.1", resolve));
  try {
    const api = transport();
    const result = await api.run("oauth2/token", `http://private-user:private-pass@127.0.0.1:${proxy.address().port}`, { method: "POST", body: "refresh_token=private-token" });
    assert.equal(result.response.status, 502);
    assert.equal(result.response.syncErrorSource, "proxy_connect");
    assert.equal(result.response.syncProxyTunnelStatus, 502);
    assert.deepEqual(api.health, [false]);
    assert.deepEqual(requests, [{ method: "CONNECT", url: "discord.invalid:443" }]);
    const reason = describeBotSyncPause({ syncHttpStatus: result.response.status, syncErrorSource: result.response.syncErrorSource, syncProxyTunnelStatus: result.response.syncProxyTunnelStatus }, { mode: "refresh", transport: "proxy" }, "123");
    assert.equal(reason.kind, "proxy_gateway");
    assert.match(reason.message, /proxy rejected the CONNECT tunnel.*did not reach Discord/);
    assert.doesNotMatch(JSON.stringify(reason), /private|refresh_token|127\.0/);
  } finally { await new Promise(resolve => proxy.close(resolve)); }
});

test("a verified target HTTPS 502 after CONNECT 200 is distinguished from the proxy's own response", async () => {
  const api = transport({ request: (_target, _options, callback) => {
    const req = new EventEmitter();
    req.setTimeout = () => {}; req.write = () => {};
    req.end = () => queueMicrotask(() => {
      req.emit("proxyConnect", { statusCode: 200, headers: { "secret-header": "private" } });
      req.emit("proxy", {});
      const response = new EventEmitter();
      response.statusCode = 502; response.headers = {};
      response.socket = { encrypted: true, authorized: true };
      callback(response); response.emit("data", Buffer.from("{}")); response.emit("end");
    });
    return req;
  } });
  const result = await api.run("oauth2/token", "http://unused-proxy:8080");
  assert.equal(result.response.syncErrorSource, "discord_response");
  assert.equal(result.response.syncProxyTunnelStatus, 200);
  assert.deepEqual(api.health, [true]);
  const reason = describeBotSyncPause({ syncHttpStatus: 502, syncErrorSource: result.response.syncErrorSource, syncProxyTunnelStatus: 200 }, { mode: "refresh", transport: "proxy" }, "123");
  assert.equal(reason.source, "discord_response");
  assert.match(reason.message, /Discord HTTPS endpoint.*proxy tunnel was established/);
  assert.doesNotMatch(reason.message, /proxy rejected/);
});

test("network failures before and after tunnel establishment retain that distinction", async () => {
  for (const connected of [false, true]) {
    const api = transport({ request: () => {
      const req = new EventEmitter(); req.setTimeout = () => {}; req.write = () => {};
      req.end = () => queueMicrotask(() => {
        if (connected) req.emit("proxyConnect", { statusCode: 200 });
        req.emit("error", Object.assign(Error("private credentials"), { code: "ETIMEDOUT" }));
      }); return req;
    } });
    await assert.rejects(api.run("oauth2/token", "http://unused-proxy:8080"), error => {
      assert.equal(error.syncErrorSource, connected ? "tunnel_connection" : "proxy_connection");
      assert.equal(error.syncProxyTunnelStatus, connected ? 200 : undefined);
      return true;
    });
  }
});
