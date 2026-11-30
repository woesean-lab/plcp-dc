import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
const { StaticRouter } = require("react-router-dom/server");
const output = await build({
  stdin: { contents: 'export { OrderTransferHistory } from "./src/components/OrderTransferHistory.tsx";', resolveDir: fileURLToPath(new URL("../", import.meta.url)), loader: "tsx" },
  bundle: true, write: false, jsx: "automatic", format: "cjs", platform: "node", packages: "external", loader: { ".css": "empty" }, logLevel: "silent"
});
const module = { exports: {} };
new Function("require", "module", "exports", output.outputFiles[0].text)(require, module, module.exports);
const record = { orderId: "source?&order", transferredAt: "2026-11-30T12:00:00Z", amount: 302, serverName: "Original community", requestedVia: "monitor" };
const render = order => renderToStaticMarkup(React.createElement(StaticRouter, null,
  React.createElement(module.exports.OrderTransferHistory, { order, formatTime: value => `Date: ${value}` })));

test("regular orders do not claim a transfer origin", () => {
  assert.equal(render({ amount: 302 }), "");
  assert.equal(render({ transferredFrom: { orderId: " " } }), "");
});

test("incoming transfer history exposes the exact source, count, time and request channel", () => {
  const html = render({ transferredFrom: record });
  for (const text of ["Created from a waiting-member transfer", "Original community", "302", "2026-11-30T12:00:00Z", "Customer monitor", "Open source order"]) assert.ok(html.includes(text), text);
  assert.ok(html.includes('/orders?uniqid=source%3F%26order&amp;provider=community'));
  assert.ok(html.includes('target="_blank"'));
  assert.ok(html.includes('rel="noopener noreferrer"'));
});

test("legacy transfers show their recorded source without inventing counts or a customer requester", () => {
  const html = render({ amount: 999, transferredFrom: { orderId: "legacy-source", transferredAt: record.transferredAt } });
  assert.ok(html.includes("legacy-source"));
  assert.ok(html.includes("Not recorded"));
  assert.equal(html.includes("Customer monitor"), false);
  assert.equal(html.includes("Admin console"), false);
  assert.equal(html.includes("999"), false);
});

test("chained transfers preserve both directions and separate original amounts", () => {
  const html = render({ transferredFrom: record, remainingTransfer: { ...record, orderId: "destination", amount: 200, serverName: "Next server", requestedVia: "admin" } });
  for (const text of ["Open source order", "Open destination order", "302", "200", "Next server", "Admin console", "Customer monitor"]) assert.ok(html.includes(text), text);
});
