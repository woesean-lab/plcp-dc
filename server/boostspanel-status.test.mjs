import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
const ast = ts.createSourceFile("index.mjs", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const route = ast.statements.find(statement => ts.isExpressionStatement(statement)
  && ts.isCallExpression(statement.expression)
  && statement.expression.arguments[0]?.text === "/api/boostspanel/status");

async function runStatusCheck(transport) {
  let handler;
  const requireSession = () => {};
  vm.runInNewContext(route.getText(ast), {
    AbortSignal, fetch: transport, requireSession,
    app: { get(path, auth, next) {
      assert.equal(path, "/api/boostspanel/status");
      assert.equal(auth, requireSession);
      handler = next;
    } }
  });
  const response = { headers: {}, statusCode: 200,
    set(key, value) { this.headers[key] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; }
  };
  await handler({}, response);
  return response;
}

test("BoostsPanel status uses a fixed, credential-free GET and exposes only reachability", async () => {
  let requests = 0;
  const result = await runStatusCheck(async (url, options) => {
    requests += 1;
    assert.equal(url, "https://boostspanel.com/api/status");
    assert.equal(options.method, "GET");
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    assert.equal(JSON.stringify(options.headers), '{"Accept":"application/json"}');
    assert.equal(options.body, undefined);
    assert.ok(options.signal instanceof AbortSignal);
    return Response.json({ ok: true, service: "boosts-api", extra: "external value" });
  });
  assert.equal(requests, 1);
  assert.equal(result.headers["Cache-Control"], "no-store");
  assert.equal(result.statusCode, 200);
  assert.equal(JSON.stringify(result.body), '{"connected":true}');
});

test("BoostsPanel status handles unreachable, unhealthy and malformed responses", async () => {
  const transports = [
    async () => { throw new Error("upstream request failed"); },
    async () => Response.json({ ok: true }, { status: 503 }),
    async () => Response.json({ ok: false }),
    async () => new Response("not JSON")
  ];
  for (const transport of transports) {
    const result = await runStatusCheck(transport);
    assert.equal(result.statusCode, 502);
    assert.equal(result.body.connected, false);
    assert.match(result.body.message, /healthy API status/);
  }
});
