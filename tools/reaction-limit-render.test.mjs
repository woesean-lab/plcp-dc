import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import React from "react";
import { getCustomerReactionSummary } from "../server/customer-order-reactions.mjs";
import { renderToStaticMarkup } from "react-dom/server";

const output = await build({
  stdin: { contents: 'export { ReactionPanel } from "./src/components/ReactionPanel.tsx"; export { CustomerOrderReactionPanel } from "./src/components/CustomerOrderReactionPanel.tsx";', resolveDir: fileURLToPath(new URL("../", import.meta.url)), loader: "tsx" },
  bundle: true, write: false, jsx: "automatic", format: "cjs", platform: "node", packages: "external",
  loader: { ".css": "empty" }, define: { "import.meta.env": "{}" }, logLevel: "silent"
});
const module = { exports: {} };
new Function("require", "module", "exports", output.outputFiles[0].text)(createRequire(import.meta.url), module, module.exports);
const noop = () => {};
function render(props) {
  return renderToStaticMarkup(React.createElement(module.exports.ReactionPanel, {
    collapsible: true, failed: 0, eligibleMembers: 50, messageDraft: "", countDraft: 1,
    selectedEmojis: ["mixed"], saving: false, requestEnabled: false, requests: [],
    onMessageChange: noop, onCountChange: noop, onEmojiSelectionChange: noop, onSubmit: noop, ...props
  }));
}

test("request history displays queued, stalled, retry and failure explanations in the actual panel", () => {
  const base = { id: "feedback", messageLink: "https://discord.com/channels/1/2/3", requestedCount: 1, assignedCount: 1, completedCount: 0, createdAt: new Date().toISOString() };
  const history = request => render({ limit: 50, completed: 0, remaining: 49, requests: [request] });
  assert.match(history(base), /Queued\. Waiting for reaction processing\./);
  const waiting = history({ ...base, createdAt: new Date(Date.now() - 5 * 60_000).toISOString() });
  assert.match(waiting, /No progress update for 5 min\./);
  assert.match(waiting, /monitor-reaction-history-feedback" data-tone="warning"/);
  const retry = history({ ...base, pendingMessage: "The member connection timed out. Another attempt is queued.", pendingWarning: true });
  assert.match(retry, /The member connection timed out/);
  const failed = history({ ...base, failedCount: 1, failureMessages: ["Members cannot access this message or add reactions."] });
  assert.match(failed, /Members cannot access this message or add reactions\./);
  assert.match(failed, /Show 1 failed reaction details/);
  assert.match(failed, /monitor-reaction-history-feedback" data-tone="danger"/);
  assert.equal(history({ ...base, completedCount: 1 }).includes("Queued. Waiting"), false);
  assert.equal(history({ ...base, cancelledCount: 1 }).includes("No progress update"), false);
  assert.equal(history({ ...base, lastProgressAt: new Date().toISOString(), createdAt: "2020-01-01" }).includes("No progress update"), false);
});

test("lowering the cap below usage preserves actual queued and delivered counts in the panel", () => {
  const html = render({ limit: 20, used: 100, completed: 50, remaining: 0 });
  const pending = html.match(/data-tone="pending"[\s\S]*?<small>/)?.[0] || "";
  assert.ok(pending.includes("<strong>50</strong>"), "the real pending count remains 50 even though the cap is 20");
  const delivered = html.match(/data-tone="success"[\s\S]*?<small>/)?.[0] || "";
  assert.ok(delivered.includes("<strong>50</strong>"));
  assert.equal(html.includes('class="reaction-allowance-indicator"'), false);
});

test("the manually raised first-day limit appears as 1000 with 950 left after 50 reactions", () => {
  const html = render({ limit: 1000, used: 50, completed: 50, remaining: 950 });
  const available = html.match(/data-tone="available"[\s\S]*?<small>/)?.[0] || "";
  assert.ok(available.includes("<strong>950</strong>"));
  assert.ok(html.includes("50 of 1000 reactions delivered"));
});

test("customer summary keeps its progress block and countdown without the repeated allowance paragraphs", () => {
  const html = render({ limit: 100, used: 0, completed: 0, remaining: 100, description: "Duplicate allowance description", resetsAt: "2099-01-01T21:00:00Z", onEditLimit: noop, limitActionLabel: "Manage reactions" });
  assert.equal(html.includes("Duplicate allowance description"), false);
  assert.ok(html.includes('class="monitor-reaction-overview"'));
  assert.ok(html.includes("0 of 100 reactions delivered"));
  assert.ok(html.includes('aria-label="Reaction delivery summary"'));
  assert.ok(html.includes('class="reaction-reset-countdown"'));
  assert.equal(html.includes('aria-label="Daily reactions remaining"'), false);
  const heading = html.match(/<summary[\s\S]*?<\/summary>/)?.[0] || "";
  assert.ok(heading.includes('class="reaction-reset-countdown"'), "countdown remains in the summary independently of open state");
  assert.ok(heading.includes("Manage reactions"), "manage belongs to the header");
  assert.ok(heading.indexOf("Manage reactions") < heading.indexOf('class="reaction-reset-countdown"'));
  assert.equal(html.includes("monitor-reaction-collapse-meta"), false);
  assert.equal((html.match(/class="reaction-reset-countdown"/g) || []).length, 1);
  const workspace = render({ collapsible: false, limit: 100, completed: 0, remaining: 100 });
  assert.ok(workspace.includes('class="monitor-reaction-overview"'), "the full admin workspace keeps its overview");
});


test("admin and Monitor keep the complete request history after the daily allowance renews", () => {
  const boundary = Date.parse("2026-11-24T21:00:00.000Z");
  const order = { provider: "community", status: "COMPLETED", reactionDailyLimit: 50,
    categoryAllocations: [{ categoryId: "pool", reactionUseEnabled: true, isPeriodic: true, expiredAt: "2099-01-01" }],
    reactionRequests: [{ id: "previous-day", source: "customer", quotaDay: "2026-11-24", createdAt: "2026-11-24T20:00:00Z", messageLink: "https://discord.com/channels/1/2/3", requestedCount: 2,
      assignments: [{ reactionState: "completed" }, { reactionState: "completed" }] }]
  };
  const summary = getCustomerReactionSummary(order, boundary);
  assert.equal(summary.remaining, 50); assert.equal(summary.completed, 0);
  for (const access of ["admin", "public"]) {
    const html = renderToStaticMarkup(React.createElement(module.exports.CustomerOrderReactionPanel, { uniqid: "order", summary, access, onUpdate() {} }));
    assert.ok(html.includes("Request history")); assert.ok(html.includes("1 total"));
    assert.ok(html.includes("2 reactions")); assert.ok(html.includes("2/2"));
    assert.ok(html.includes("0 of 50 reactions delivered"));
    assert.ok(html.includes('href="https://discord.com/channels/1/2/3"'));
  }
});

test("admin and Monitor hide the reset timer until the initial quota is consumed, then show the anchored deadline", () => {
  const now = Date.now();
  const order = { provider: "community", status: "COMPLETED", amount: 3, reactionDailyLimit: 50,
    reactionFirstDayLimit: 3, reactionQuotaMode: "rolling", reactionEnabledAt: new Date(now - 2 * 86_400_000).toISOString(),
    categoryAllocations: [{ categoryId: "pool", reactionUseEnabled: true, isPeriodic: true, expiredAt: "2099-01-01" }], reactionRequests: [] };
  const anchorAt = new Date(now - 1000).toISOString();
  const initial = getCustomerReactionSummary(order, now);
  const anchored = getCustomerReactionSummary({ ...order, reactionQuotaAnchorAt: anchorAt, reactionRequests: [{ id: "first", source: "customer", quotaDay: "initial", createdAt: anchorAt,
    assignments: Array.from({ length: 3 }, () => ({ reactionState: "completed", reactionCompletedAt: anchorAt })) }] }, now);
  assert.equal(initial.resetsAt, null);
  assert.equal(initial.todayLimit, 3);
  assert.equal(anchored.resetsAt, new Date(now - 1000 + 86_400_000).toISOString());
  for (const access of ["admin", "public"]) {
    const renderSummary = summary => renderToStaticMarkup(React.createElement(module.exports.CustomerOrderReactionPanel, { uniqid: "order", summary, access, onUpdate() {} }));
    const before = renderSummary(initial);
    assert.ok(before.includes("0 of 3 reactions delivered"));
    assert.doesNotMatch(before, /class="reaction-reset-countdown"/);
    const after = renderSummary(anchored);
    assert.ok(after.includes("3 of 3 reactions delivered"));
    assert.equal((after.match(/class="reaction-reset-countdown"/g) || []).length, 1);
  }
});
