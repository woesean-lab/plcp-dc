import test from "node:test";
import assert from "node:assert/strict";
import { getReactionRequestFeedback } from "../shared/reaction-request-feedback.mjs";
import { getCustomerReactionSummary } from "./customer-order-reactions.mjs";

test("pending requests distinguish queued, connecting and recorded errors without leaking raw diagnostics", () => {
  const feedback = detail => getReactionRequestFeedback({ assignments: [{ reactionState: "pending", reactionDetails: detail }] });
  assert.equal(feedback("Waiting for the delivered member's Onliner Gateway connection before reacting.").pendingWarning, false);
  assert.match(feedback("Connecting this member to the Onliner Gateway before reacting.").pendingMessage, /^Connecting/);
  assert.match(getReactionRequestFeedback({ assignments: [
    { reactionState: "pending", reactionDetails: "Queued." },
    { reactionState: "pending", reactionDetails: "Sending this member's reaction to Discord." }
  ] }).pendingMessage, /^Sending/, "current processing must take priority over the other queued members");
  const retrying = feedback("ETIMEDOUT through http://fake-user:fake-password@proxy.invalid/private?token=fake-token for member private-member");
  assert.equal(retrying.pendingWarning, true);
  assert.equal(retrying.pendingMessage, "The member connection timed out. Another attempt is queued.");
  for (const privateValue of ["fake-user", "fake-password", "proxy.invalid", "fake-token", "private-member"]) {
    assert.equal(JSON.stringify(retrying).includes(privateValue), false);
  }
});

test("failed messages are safe, deduplicated and terminal work has no pending explanation", () => {
  const value = getReactionRequestFeedback({ assignments: [
    { reactionState: "failed", reactionDetails: "HTTP 403 Missing Access; member private-one" },
    { reactionState: "failed", reactionDetails: "Missing permissions; member private-two" },
    { reactionState: "failed", reactionDetails: "Gateway 4004 account token rejected: fake-token" },
    { reactionState: "completed", reactionDetails: "Reaction added." },
    { reactionState: "cancelled", reactionDetails: "Cancelled." }
  ] });
  assert.equal(value.pendingMessage, undefined);
  assert.deepEqual(value.failureMessages, ["Members cannot access this message or add reactions.", "Discord rejected a member's account connection."]);
  assert.equal(JSON.stringify(value).includes("private-"), false);
  assert.equal(JSON.stringify(value).includes("fake-token"), false);
});

test("progress uses the latest saved attempt or completion and ignores malformed timestamps", () => {
  const value = getReactionRequestFeedback({ assignments: [
    { reactionState: "pending", reactionUpdatedAt: "2026-12-12T01:00:00Z" },
    { reactionState: "completed", reactionCompletedAt: "2026-12-12T01:01:00Z" },
    { reactionState: "pending", reactionUpdatedAt: "not-a-date" }
  ] });
  assert.equal(value.lastProgressAt, "2026-12-12T01:01:00.000Z");
  assert.equal(getReactionRequestFeedback({ assignments: [{ reactionState: "pending" }] }).lastProgressAt, undefined);
});

test("the actual customer summary includes safe pending and failed explanations without changing quota counts", () => {
  const order = { provider: "community", status: "INVITES PAUSED", reactionDailyLimit: 50,
    categoryAllocations: [{ reactionUseEnabled: true, isPeriodic: true, expiredAt: "2099-01-01" }],
    reactionRequests: [{ id: "visible", source: "customer", createdAt: "2026-12-12T01:00:00Z", requestedCount: 3,
      assignments: [
        { discordUserId: "private-member", reactionState: "pending", reactionDetails: "ECONNRESET fake-token", reactionUpdatedAt: "2026-12-12T01:01:00Z" },
        { discordUserId: "private-member", reactionState: "failed", reactionDetails: "HTTP 404 Unknown Message" },
        { discordUserId: "private-member", reactionState: "completed" }
      ] }]
  };
  const summary = getCustomerReactionSummary(order, Date.parse("2026-12-12T01:02:00Z"));
  assert.equal(summary.used, 2);
  assert.equal(summary.remaining, 48);
  assert.equal(summary.requests[0].failedCount, 1);
  assert.equal(summary.requests[0].pendingWarning, true);
  assert.match(summary.requests[0].pendingMessage, /Could not establish/);
  assert.deepEqual(summary.requests[0].failureMessages, ["The Discord message or channel could not be found."]);
  assert.equal(JSON.stringify(summary).includes("private-member"), false);
  assert.equal(JSON.stringify(summary).includes("fake-token"), false);
});
