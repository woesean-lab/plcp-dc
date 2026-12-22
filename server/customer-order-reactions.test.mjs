import test from "node:test";
import assert from "node:assert/strict";
import { customerReactionDay, customerReactionMemberEligible, getCustomerReactionSummary, getCustomerReactionOverview, initializeCustomerReactionQuota, planCustomerReactionSettings, validateCustomerReactionLimit } from "./customer-order-reactions.mjs";
import { createCommunityReactionMessageHandler } from "./community-reaction-message.mjs";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { CUSTOMER_REACTION_SAVE_FIELDS_SQL } from "./customer-order-reactions.mjs";

const now = Date.parse("2026-11-20T20:59:59Z");
const base = { uniqid: "sample", provider: "community", status: "COMPLETED", serverId: "server", categoryId: "online", reactionDailyLimit: 50, reactionCapacity: 50,
  reactionQuotaMode: "calendar",
  categoryAllocations: [{ categoryId: "online", allocationId: "active", reactionUseEnabled: true, isPeriodic: true, expiredAt: "2099-01-01" }],
  communityResults: [{ discordUserId: "one", categoryId: "online", allocationId: "active", state: "joined" }], reactionRequests: [] };
const request = (states, date = "2026-11-20T20:00:00Z", source = "customer") => ({ id: "request", source, messageLink: "message", requestedCount: states.length, createdAt: date,
  assignments: states.map((reactionState) => ({ discordUserId: "private-member", reactionState, reactionEmoji: "👍" })) });
const dayMs = 86_400_000;
const rollingOrder = (amount = 100) => ({ ...base, amount, reactionQuotaMode: "rolling", reactionFirstDayLimit: amount,
  reactionEnabledAt: "2026-11-20T10:00:00Z", createdAt: "2026-11-20T10:00:00Z" });

test("a new unused allowance retains the initial member amount across days without a reset countdown", () => {
  for (const order of [rollingOrder(), { ...rollingOrder(), reactionQuotaMode: undefined }]) {
    for (const at of [now, now + 1000, now + 15 * dayMs]) {
      const summary = getCustomerReactionSummary(order, at);
      assert.equal(summary.firstDay, true);
      assert.equal(summary.todayLimit, 100);
      assert.equal(summary.remaining, 100);
      assert.equal(summary.quotaDay, "initial");
      assert.equal(summary.resetsAt, null);
    }
  }
});

test("partial initial usage survives calendar days and pending reservations cannot begin the reset countdown", () => {
  const order = { ...rollingOrder(5), reactionRequests: [
    { ...request(["completed", "completed", "failed", "cancelled"], "2026-11-20T20:00:00Z"), quotaDay: "initial" },
    { ...request(["pending", "pending", "pending"], "2026-11-21T10:00:00Z"), id: "pending", quotaDay: "initial" }
  ] };
  const summary = getCustomerReactionSummary(order, now + 3 * dayMs);
  assert.equal(summary.firstDay, true);
  assert.equal(summary.used, 5);
  assert.equal(summary.completed, 2);
  assert.equal(summary.remaining, 0);
  assert.equal(summary.resetsAt, null);
  const reserved = initializeCustomerReactionQuota(order, now + 3 * dayMs);
  assert.ok(!reserved.reactionQuotaAnchorAt);

  order.reactionRequests[1].assignments[0].reactionState = "failed";
  order.reactionRequests[1].assignments[1].reactionState = "cancelled";
  const released = getCustomerReactionSummary(order, now + 4 * dayMs);
  assert.equal(released.used, 3);
  assert.equal(released.remaining, 2);
  assert.equal(released.resetsAt, null);
});

test("initial exhaustion starts a full 24-hour countdown and anchors subsequent resets at the same time", () => {
  const exhaustion = Date.parse("2026-11-23T09:18:43.456Z");
  const order = { ...rollingOrder(3), reactionRequests: [{ ...request(["completed", "completed", "completed"]), quotaDay: "initial" }] };
  const anchored = initializeCustomerReactionQuota(order, exhaustion, { exhaustionAt: exhaustion });
  const anchorAt = new Date(exhaustion).toISOString();
  const firstReset = new Date(exhaustion + dayMs).toISOString();
  assert.equal(anchored.reactionQuotaAnchorAt, anchorAt);
  for (const at of [exhaustion, exhaustion + dayMs - 1]) {
    const summary = getCustomerReactionSummary(anchored, at);
    assert.equal(summary.firstDay, true);
    assert.equal(summary.used, 3);
    assert.equal(summary.remaining, 0);
    assert.equal(summary.quotaDay, "initial");
    assert.equal(summary.resetsAt, firstReset);
  }
  const firstCycle = getCustomerReactionSummary(anchored, exhaustion + dayMs);
  assert.equal(firstCycle.firstDay, false);
  assert.equal(firstCycle.todayLimit, 50);
  assert.equal(firstCycle.remaining, 50);
  assert.equal(firstCycle.quotaDay, `rolling:${firstReset}`);
  assert.equal(firstCycle.resetsAt, new Date(exhaustion + 2 * dayMs).toISOString());
  const later = getCustomerReactionSummary(anchored, exhaustion + 4 * dayMs + 1000);
  assert.equal(later.resetsAt, new Date(exhaustion + 5 * dayMs).toISOString());
  assert.equal(later.requests.length, 1);
  assert.equal(initializeCustomerReactionQuota(anchored, exhaustion + 2 * dayMs, { exhaustionAt: exhaustion + 2 * dayMs }).reactionQuotaAnchorAt, anchorAt);
});

test("an interrupted initial exhaustion recovers its original completion timestamp instead of restarting the clock", () => {
  const completedAt = ["2026-11-22T11:00:00.000Z", "2026-11-22T06:00:00.000Z", "2026-11-22T09:00:00.000Z"];
  const order = { ...rollingOrder(3), reactionRequests: [{ ...request(Array(3).fill("completed")), quotaDay: "initial", assignments:
    completedAt.map(reactionCompletedAt => ({ reactionState: "completed", reactionCompletedAt })) }] };
  const recoveredAt = Date.parse("2026-11-23T08:00:00Z");
  assert.equal(order.reactionQuotaAnchorAt, undefined);
  assert.equal(getCustomerReactionSummary(order, recoveredAt).resetsAt, "2026-11-23T11:00:00.000Z");
  const recovered = initializeCustomerReactionQuota(order, recoveredAt);
  assert.equal(recovered.reactionQuotaAnchorAt, completedAt[0]);
});

test("rolling cycles account for only their own quota and preserve previous pending history", () => {
  const anchor = Date.parse("2026-11-23T09:18:43.456Z");
  const firstCycle = new Date(anchor + dayMs).toISOString();
  const secondCycle = new Date(anchor + 2 * dayMs).toISOString();
  const order = { ...rollingOrder(3), reactionQuotaAnchorAt: new Date(anchor).toISOString(), reactionRequests: [
    { ...request(["completed", "completed", "completed"]), quotaDay: "initial" },
    { ...request(["completed", "pending"], firstCycle), id: "previous", quotaDay: `rolling:${firstCycle}` },
    { ...request(["completed", "pending", "failed", "cancelled"], secondCycle), id: "current", quotaDay: `rolling:${secondCycle}` },
    { ...request(["pending"], secondCycle, "admin"), id: "private-admin" }
  ] };
  const summary = getCustomerReactionSummary(order, anchor + 2 * dayMs + 1000);
  assert.equal(summary.used, 2);
  assert.equal(summary.completed, 1);
  assert.equal(summary.failed, 1);
  assert.equal(summary.remaining, 48);
  assert.equal(summary.totalUsed, 7);
  assert.deepEqual(summary.requests.map(row => row.id), ["request", "previous", "current"]);
  order.reactionRequests[1].assignments[1].reactionState = "cancelled";
  const cancelled = getCustomerReactionSummary(order, anchor + 2 * dayMs + 2000);
  assert.equal(cancelled.remaining, 48);
  assert.equal(cancelled.requests[1].cancelledCount, 1);
});

test("legacy customer usage keeps its calendar allowance while unused orders adopt rolling mode", () => {
  const unused = { ...rollingOrder(), reactionQuotaMode: undefined };
  assert.equal(initializeCustomerReactionQuota(unused, now).reactionQuotaMode, "rolling");
  const legacy = { ...unused, reactionRequests: [request(["completed"], "2026-11-19T20:00:00Z")] };
  assert.equal(initializeCustomerReactionQuota(legacy, now).reactionQuotaMode, "calendar");
  const summary = getCustomerReactionSummary(legacy, now);
  assert.equal(summary.resetsAt, "2026-11-20T21:00:00.000Z");
  assert.equal(summary.requests.length, 1);
});

test("changing the limit may exhaust an initial rolling allowance and later settings edits retain the anchor", () => {
  const order = { ...rollingOrder(100), reactionRequests: [{ ...request(Array(10).fill("completed")), quotaDay: "initial" }] };
  const updated = planCustomerReactionSettings(order, 10, now);
  const anchorAt = new Date(now).toISOString();
  assert.equal(updated.reactionQuotaAnchorAt, anchorAt);
  assert.equal(getCustomerReactionSummary(updated, now).remaining, 0);
  const disabled = planCustomerReactionSettings(updated, 10, now + 1000, { enabled: false });
  const enabled = planCustomerReactionSettings(disabled, 25, now + 2000);
  assert.equal(enabled.reactionQuotaAnchorAt, anchorAt);
  assert.equal(getCustomerReactionSummary(enabled, now + 2000).resetsAt, new Date(now + dayMs).toISOString());
  assert.equal(getCustomerReactionSummary(enabled, now + dayMs).todayLimit, 25);
});

test("customer reactions require order opt-in, category permission and active support", () => {
  assert.equal(getCustomerReactionSummary(base, now).enabled, true);
  assert.equal(getCustomerReactionSummary({ ...base, reactionDailyLimit: 0 }, now).enabled, false);
  for (const patch of [{ reactionUseEnabled: false }, { isPeriodic: false }, { expiredAt: new Date(now).toISOString() }]) {
    const order = { ...base, categoryAllocations: [{ ...base.categoryAllocations[0], ...patch }] };
    assert.equal(getCustomerReactionSummary(order, now).enabled, false);
    assert.equal(customerReactionMemberEligible(order, order.communityResults[0], now), false);
  }
  assert.equal(getCustomerReactionSummary({ ...base, status: "PROCESS" }, now).ready, false);
  assert.equal(customerReactionMemberEligible(base, { ...base.communityResults[0], membershipStatus: "removed" }, now), false);
  assert.equal(customerReactionMemberEligible(base, { ...base.communityResults[0], allocationId: "unrelated" }, now), false);
});

test("reaction readiness includes Invites paused while other unfinished delivery states remain locked", () => {
  for (const status of ["COMPLETED", "PARTIAL", "INVITES PAUSED", "invites paused"]) {
    assert.equal(getCustomerReactionSummary({ ...base, status }, now).ready, true);
  }
  for (const status of ["PROCESS", "WAITING", "RECOVERING", "PAUSED", "ERROR", "CANCELLED", undefined]) {
    assert.equal(getCustomerReactionSummary({ ...base, status }, now).ready, false);
  }
});

test("daily limits reset at midnight in Türkiye and count only customer reservations", () => {
  const order = { ...base, reactionRequests: [request(["completed", "pending", "failed", "cancelled"]), request(["completed"], "2026-11-19T20:00:00Z"), request(["pending"], undefined, "admin")] };
  const summary = getCustomerReactionSummary(order, now);
  assert.equal(customerReactionDay(now), "2026-11-20");
  assert.equal(summary.used, 2);
  assert.equal(summary.remaining, 48);
  assert.equal(summary.completed, 1);
  assert.equal(summary.failed, 1);
  assert.equal(summary.resetsAt, "2026-11-20T21:00:00.000Z");
  assert.equal(getCustomerReactionSummary(order, now + 1000).remaining, 50);
  assert.equal(JSON.stringify(summary).includes("private-member"), false, "customer history contains no member identifiers");
});

test("shared-pool portions retain their individual support and category eligibility", () => {
  const order = { ...base, categoryAllocations: [...base.categoryAllocations,
    { ...base.categoryAllocations[0], allocationId: "expired", expiredAt: "2026-11-01" },
    { ...base.categoryAllocations[0], allocationId: "disabled", reactionUseEnabled: false }],
    communityResults: ["active", "expired", "disabled"].map((allocationId) => ({ ...base.communityResults[0], discordUserId: allocationId, allocationId })) };
  assert.deepEqual(order.communityResults.map((member) => customerReactionMemberEligible(order, member, now)), [true, false, false]);
  assert.equal(getCustomerReactionSummary(order, now).eligibleMembers, 1);
});

test("creation accepts presets only for enabled categories with a support period", () => {
  const categories = [{ reaction_use_enabled: true, is_periodic: true }];
  for (const limit of [50, 100, 200, 500]) assert.equal(validateCustomerReactionLimit(categories, limit), limit);
  assert.equal(validateCustomerReactionLimit([], undefined), 0);
  for (const value of ["50", -1, 51, 1.5]) assert.throws(() => validateCustomerReactionLimit(categories, value));
  assert.throws(() => validateCustomerReactionLimit([{ reaction_use_enabled: true, is_periodic: false }], 50));
  assert.throws(() => validateCustomerReactionLimit([{ reaction_use_enabled: false, is_periodic: true }], 50));
});

test("100/500 member orders receive their member amount on the first day, then the selected daily limit", () => {
  for (const amount of [100, 500]) {
    const order = { ...base, amount, createdAt: "2026-11-20T10:00:00Z", reactionEnabledAt: "2026-11-20T10:00:00Z", reactionFirstDayLimit: amount };
    const first = getCustomerReactionSummary(order, now);
    assert.equal(first.firstDay, true);
    assert.equal(first.todayLimit, amount);
    assert.equal(first.remaining, amount);
    assert.equal(first.dailyLimit, 50);
    const second = getCustomerReactionSummary(order, now + 1000);
    assert.equal(second.firstDay, false);
    assert.equal(second.todayLimit, 50);
    assert.equal(second.remaining, 50);
  }
});

test("late activation grants the initial allowance once; manual changes apply today without resetting usage", () => {
  const disabled = { ...base, amount: 500, createdAt: "2026-09-01", reactionDailyLimit: 0 };
  const enabled = planCustomerReactionSettings(disabled, 50, now);
  assert.equal(enabled.reactionEnabledAt, new Date(now).toISOString());
  assert.equal(enabled.reactionFirstDayLimit, 500);
  assert.equal(getCustomerReactionSummary(enabled, now).remaining, 500);
  const used = { ...enabled, reactionRequests: [request(["completed", "pending"])] };
  const increased = planCustomerReactionSettings(used, 100, now + 200);
  assert.equal(increased.reactionEnabledAt, enabled.reactionEnabledAt);
  assert.equal(increased.reactionFirstDayLimit, 100);
  assert.equal(getCustomerReactionSummary(increased, now + 200).remaining, 98);
  assert.equal(getCustomerReactionSummary(increased, now + 1000).todayLimit, 100);
  const laterIncrease = planCustomerReactionSettings(increased, 1000, now + 2000);
  assert.equal(getCustomerReactionSummary(laterIncrease, now + 2000).firstDay, false);
  assert.equal(getCustomerReactionSummary(laterIncrease, now + 2000).todayLimit, 1000);
  assert.equal(laterIncrease.reactionEnabledAt, enabled.reactionEnabledAt);
  assert.equal(laterIncrease.reactionRequests.length, 1);
  assert.equal(getCustomerReactionSummary(planCustomerReactionSettings(laterIncrease, 50, now + 2000), now + 2000).todayLimit, 50);
  for (const value of [0, -1, 2.5, "100"]) assert.throws(() => planCustomerReactionSettings(used, value, now), { statusCode: 400 });
  assert.throws(() => planCustomerReactionSettings({ ...used, categoryAllocations: [{ ...used.categoryAllocations[0], reactionUseEnabled: false }] }, 100, now), { statusCode: 409 });
});

test("saving an already-configured 1000 applies it to a 50-reaction first day and keeps 50 used", () => {
  const order = { ...base, amount: 50, reactionDailyLimit: 1000, reactionEnabledAt: "2026-11-20T10:00:00Z", reactionFirstDayLimit: 50, reactionRequests: [request(Array(50).fill("completed"))] };
  const changed = planCustomerReactionSettings(order, 1000, now);
  const summary = getCustomerReactionSummary(changed, now);
  assert.equal(summary.todayLimit, 1000);
  assert.equal(summary.used, 50);
  assert.equal(summary.remaining, 950);
  assert.equal(Date.parse(changed.reactionEnabledAt), Date.parse(order.reactionEnabledAt));
  assert.equal(changed.reactionLimitUpdates.at(-1).firstDayLimit, 1000);
});

test("reducing a first-day or regular limit below previous usage leaves zero without deleting history", () => {
  for (const enabledAt of ["2026-11-20T10:00:00Z", "2026-09-01"]) {
    const order = { ...base, amount: 50, reactionDailyLimit: 1000, reactionEnabledAt: enabledAt, reactionFirstDayLimit: 1000, reactionRequests: [request(Array(50).fill("completed"))] };
    const changed = planCustomerReactionSettings(order, 20, now);
    const summary = getCustomerReactionSummary(changed, now);
    assert.equal(summary.dailyLimit, 20);
    assert.equal(summary.todayLimit, 20);
    assert.equal(summary.used, 50);
    assert.equal(summary.completed, 50);
    assert.equal(summary.remaining, 0);
    assert.deepEqual(changed.reactionRequests, order.reactionRequests);
    assert.equal(getCustomerReactionSummary(planCustomerReactionSettings(changed, 100, now), now).remaining, 50);
  }
});

test("increasing a later day's daily limit does not clear the reactions already used that day", () => {
  const order = { ...base, amount: 500, createdAt: "2026-09-01", reactionEnabledAt: "2026-09-01", reactionFirstDayLimit: 500, reactionRequests: [request(["completed", "pending"])] };
  const changed = planCustomerReactionSettings(order, 100, now);
  const summary = getCustomerReactionSummary(changed, now);
  assert.equal(summary.todayLimit, 100);
  assert.equal(summary.used, 2);
  assert.equal(summary.remaining, 98);
  assert.equal(summary.firstDay, false);
});

test("disabling and re-enabling keep history, daily limits and the original first-day allowance", () => {
  const original = { ...base, amount: 500, createdAt: "2026-09-01", reactionEnabledAt: new Date(now - 1000).toISOString(), reactionFirstDayLimit: 500, reactionRequests: [request(["completed", "pending"])] };
  const disabled = planCustomerReactionSettings(original, undefined, now, { enabled: false });
  const summary = getCustomerReactionSummary(disabled, now);
  assert.equal(summary.enabled, false);
  assert.equal(summary.disabled, true);
  assert.equal(summary.remaining, 0);
  assert.equal(summary.used, 2);
  assert.equal(summary.dailyLimit, 50);
  assert.deepEqual(disabled.reactionRequests, original.reactionRequests);
  const enabled = planCustomerReactionSettings(disabled, 50, now + 200);
  assert.equal(getCustomerReactionSummary(enabled, now + 200).remaining, 498);
  assert.equal(getCustomerReactionSummary(enabled, now + 200).disabled, false);
  assert.equal(enabled.reactionEnabledAt, original.reactionEnabledAt);
  const nextDay = planCustomerReactionSettings(disabled, 50, now + 2000);
  assert.equal(getCustomerReactionSummary(nextDay, now + 2000).firstDay, false);
  assert.equal(getCustomerReactionSummary(nextDay, now + 2000).todayLimit, 50);
  assert.equal(getCustomerReactionSummary(nextDay, now + 2000).totalUsed, 2);
});

test("disabling is allowed after support ends, but re-enabling still requires active access", () => {
  const expired = { ...base, categoryAllocations: [{ ...base.categoryAllocations[0], expiredAt: "2000-01-01" }] };
  const disabled = planCustomerReactionSettings(expired, undefined, now, { enabled: false });
  assert.equal(disabled.reactionDisabled, true);
  assert.throws(() => planCustomerReactionSettings(disabled, 50, now), { statusCode: 409 });
  assert.throws(() => planCustomerReactionSettings(base, 50, now, { enabled: "false" }), { statusCode: 400 });
  assert.throws(() => planCustomerReactionSettings({ ...base, provider: "dcord" }, undefined, now, { enabled: false }), { statusCode: 404 });
});

test("the Orders overview separates all-time usage from today's limit and excludes raw history", () => {
  const order = { ...base, reactionRequests: [request(["completed", "pending", "failed", "cancelled"]), request(["completed", "completed"], "2026-11-19T20:00:00Z")] };
  const overview = getCustomerReactionOverview(order, now);
  assert.equal(overview.todayLimit, 50);
  assert.equal(overview.used, 2);
  assert.equal(overview.totalUsed, 4);
  assert.equal(overview.remaining, 48);
  assert.equal("requests" in overview, false);
  assert.equal(JSON.stringify(overview).includes("private-member"), false);
  assert.equal(getCustomerReactionOverview({ ...order, categoryAllocations: [] , categoryReactionUseEnabled: false }, now).remaining, 0);
});

function endpoint(initial = base, hydrate = (order) => order) {
  let payload = structuredClone(initial);
  let lock = Promise.resolve();
  const jobs = [];
  const pool = { async connect() {
    let unlock;
    return { release() { unlock?.(); }, async query(sql, values) {
      if (sql.includes("FOR UPDATE")) {
        const previous = lock;
        lock = new Promise((resolve) => { unlock = resolve; });
        await previous;
        return { rows: [{ payload: structuredClone(payload) }] };
      }
      if (sql.startsWith("UPDATE tracked_orders")) payload = JSON.parse(values[1]);
      if (sql.includes("INSERT INTO community_reaction_jobs")) jobs.push(values);
      if (sql === "COMMIT" || sql === "ROLLBACK") { unlock?.(); unlock = undefined; }
      return { rows: [], rowCount: 1 };
    } };
  } };
  let assignedMembers = [];
  const handler = createCommunityReactionMessageHandler({ pool, hydrateCommunityOrderCategories: hydrate,
    parseDiscordMessageLink: (url) => ({ guildId: url === "other-server" ? "other" : "server", url, channelId: "channel", messageId: "message" }),
    communityReactionEmojiLimit: 20, isCommunityReactionEmoji: (emoji) => emoji === "👍", isCommunityCustomReactionSelector: () => false,
    createNaturalCommunityReactionAssignments(members, count) {
      assignedMembers = members;
      return Array.from({ length: count }, (_, i) => ({ discordUserId: members[i % members.length].discordUserId, reactionEmoji: `emoji-${i}`, reactionState: "pending" }));
    }, sanitizePublicCommunityOrder: (order) => ({ customerReactions: getCustomerReactionSummary(order) })
  });
  async function send(count, { admin = false, messageLink = "message", customerAllowance = false } = {}) {
    const response = { statusCode: 200, status(code) { this.statusCode = code; return this; }, set() { return this; }, json(body) { this.body = body; return this; } };
    await handler({ params: { uniqid: payload.uniqid }, path: admin ? "/api/community/orders/sample/reaction-message" : "/api/public/orders/sample/reaction-message",
      body: { messageLink, reactionCount: count, emojis: ["mixed"], customerAllowance } }, response, (error) => { response.error = error; });
    assert.equal(response.error, undefined);
    return response;
  }
  return { send, jobs, payload: () => payload, assignedMembers: () => assignedMembers };
}

test("Invites paused accepts public and admin customer requests using only eligible delivered members and the existing allowance", async () => {
  for (const admin of [false, true]) {
    const order = { ...base, status: "INVITES PAUSED", communityResults: [
      base.communityResults[0],
      { ...base.communityResults[0], discordUserId: "queued", state: "queued" },
      { ...base.communityResults[0], discordUserId: "joining", state: "joining" },
      { ...base.communityResults[0], discordUserId: "failed", state: "failed" },
      { ...base.communityResults[0], discordUserId: "removed", membershipStatus: "removed" }
    ] };
    const api = endpoint(order);
    const result = await api.send(1, { admin, customerAllowance: admin });
    assert.equal(result.statusCode, 200);
    assert.deepEqual(api.assignedMembers().map(member => member.discordUserId), ["one"]);
    assert.equal(api.jobs.length, 1);
    assert.equal(getCustomerReactionSummary(api.payload()).remaining, 49);
    assert.equal(api.payload().status, "INVITES PAUSED", "reaction submission must not resume member delivery");
  }
});

test("Invites paused does not bypass disabled access, support expiry, available members, quota or server validation", async () => {
  const paused = { ...base, status: "INVITES PAUSED" };
  const denied = [
    [{ ...paused, reactionDisabled: true }, 1, {}, 403],
    [{ ...paused, reactionDailyLimit: 0 }, 1, {}, 403],
    [{ ...paused, categoryAllocations: [{ ...base.categoryAllocations[0], expiredAt: "2020-01-01" }] }, 1, {}, 403],
    [{ ...paused, communityResults: [{ ...base.communityResults[0], state: "queued" }] }, 1, {}, 409],
    [paused, 51, {}, 400],
    [paused, 1, { messageLink: "other-server" }, 400]
  ];
  for (const [order, count, options, expected] of denied) {
    const api = endpoint(order);
    assert.equal((await api.send(count, options)).statusCode, expected);
    assert.equal(api.jobs.length, 0);
    assert.equal(api.payload().reactionRequests.length, 0);
  }
  for (const status of ["PROCESS", "WAITING", "RECOVERING", "PAUSED"]) {
    const api = endpoint({ ...base, status });
    assert.equal((await api.send(1)).statusCode, 409);
    assert.equal(api.jobs.length, 0);
  }
});

test("customer requests use a manually raised first-day cap and respect a subsequent decrease", async (t) => {
  t.mock.method(Date, "now", () => now);
  const order = { ...base, amount: 50, reactionDailyLimit: 1000, reactionEnabledAt: "2026-11-20T10:00:00Z", reactionFirstDayLimit: 50,
    communityResults: Array.from({ length: 50 }, (_, index) => ({ ...base.communityResults[0], discordUserId: String(index) })), reactionRequests: [request(Array(50).fill("completed"))] };
  const increased = planCustomerReactionSettings(order, 1000, now);
  const api = endpoint(increased);
  assert.equal((await api.send(950)).statusCode, 200);
  assert.equal(api.jobs.length, 950);
  assert.equal((await api.send(1)).statusCode, 400);
  const decreased = endpoint(planCustomerReactionSettings(order, 20, now));
  assert.equal((await decreased.send(1)).statusCode, 400);
  assert.equal(decreased.jobs.length, 0);
});

test("direct customer API calls cannot bypass disabled categories, support expiry or order opt-in", async () => {
  for (const order of [{ ...base, reactionDailyLimit: 0 }, { ...base, reactionDisabled: true }, { ...base, categoryAllocations: [{ ...base.categoryAllocations[0], expiredAt: "2000-01-01" }] }]) {
    const api = endpoint(order);
    assert.equal((await api.send(1)).statusCode, 403);
    assert.equal(api.jobs.length, 0);
    assert.equal((await endpoint(order).send(1, { admin: true, customerAllowance: true })).statusCode, 403);
  }
  const disabled = endpoint(base, (order) => ({ ...order, categoryAllocations: [{ ...order.categoryAllocations[0], reactionUseEnabled: false }] }));
  assert.equal((await disabled.send(1)).statusCode, 403, "current category settings override the saved snapshot");
  assert.equal((await endpoint().send(1, { messageLink: "other-server" })).statusCode, 400);
});

test("concurrent customer requests reserve the daily allowance under the existing order lock", async () => {
  const api = endpoint({ ...base, communityResults: Array.from({ length: 3 }, (_, i) => ({ ...base.communityResults[0], discordUserId: String(i) })) });
  const responses = await Promise.all([api.send(30), api.send(30)]);
  assert.deepEqual(responses.map((response) => response.statusCode).sort(), [200, 400]);
  assert.equal(api.jobs.length, 30);
  assert.equal(api.payload().reactionRequests[0].source, "customer");
  assert.equal(getCustomerReactionSummary(api.payload()).remaining, 20);
  assert.equal((await api.send(20)).statusCode, 200);
  assert.equal((await api.send(1)).statusCode, 400);
  assert.equal(api.jobs.length, 50);
});

test("customer assignments stay within their active order portion; admin flow stays available", async () => {
  const mixed = { ...base, categoryAllocations: [...base.categoryAllocations, { ...base.categoryAllocations[0], allocationId: "expired", expiredAt: "2000-01-01" }],
    communityResults: [...base.communityResults, { ...base.communityResults[0], discordUserId: "expired", allocationId: "expired" }] };
  const api = endpoint(mixed);
  assert.equal((await api.send(1)).statusCode, 200);
  assert.deepEqual(api.assignedMembers().map((member) => member.discordUserId), ["one"]);
  const admin = endpoint({ ...base, reactionDailyLimit: 0 });
  assert.equal((await admin.send(1, { admin: true })).statusCode, 200);
  assert.equal(admin.payload().reactionRequests[0].source, undefined);
});

test("Orders details uses the same daily allowance as the monitor while retaining admin member data", async () => {
  const api = endpoint({ ...base, communityResults: Array.from({ length: 3 }, (_, i) => ({ ...base.communityResults[0], discordUserId: String(i) })) });
  const admin = await api.send(30, { admin: true, customerAllowance: true });
  assert.equal(admin.statusCode, 200);
  assert.equal(admin.body.customerReactions.remaining, 20);
  assert.equal(admin.body.communityResults[0].discordUserId, "0", "authenticated responses retain the full member identity");
  assert.equal(api.payload().reactionRequests[0].source, "customer");
  assert.equal((await api.send(30)).statusCode, 400, "monitor cannot reuse allowance already reserved in Orders details");
  assert.equal((await api.send(20)).statusCode, 200);
  assert.equal((await api.send(1, { admin: true, customerAllowance: true })).statusCode, 400);
});

test("the real request handler accepts the first-day amount instead of incorrectly applying the recurring daily cap", async () => {
  const initial = { ...base, amount: 500, reactionEnabledAt: new Date().toISOString(), reactionFirstDayLimit: 500,
    communityResults: Array.from({ length: 500 }, (_, i) => ({ ...base.communityResults[0], discordUserId: String(i) })) };
  const api = endpoint(initial);
  assert.equal((await api.send(500)).statusCode, 200);
  assert.equal(api.jobs.length, 500);
  assert.equal(getCustomerReactionSummary(api.payload()).remaining, 0);
  assert.equal((await api.send(1)).statusCode, 400);
  const later = endpoint({ ...initial, reactionEnabledAt: "2026-01-01" });
  assert.equal((await later.send(100)).statusCode, 400);
  assert.equal((await later.send(50)).statusCode, 200);
});

test("new requests retain the same initial allowance across midnight and do not start a timer while reserved", async (t) => {
  let at = now;
  t.mock.method(Date, "now", () => at);
  const api = endpoint({ ...rollingOrder(5), reactionQuotaMode: undefined });
  assert.equal((await api.send(3)).statusCode, 200);
  assert.equal(api.payload().reactionQuotaMode, "rolling");
  assert.equal(api.payload().reactionRequests[0].quotaDay, "initial");
  at += 2 * dayMs;
  assert.equal(getCustomerReactionSummary(api.payload(), at).remaining, 2);
  assert.equal((await api.send(2)).statusCode, 200);
  assert.equal(api.payload().reactionRequests[1].quotaDay, "initial");
  assert.equal(getCustomerReactionSummary(api.payload(), at).resetsAt, null);
  assert.equal((await api.send(1)).statusCode, 400);
  assert.equal(api.jobs.length, 5);
});

test("the Orders customer-allowance mode enforces current category and support permissions", async () => {
  const disabled = endpoint(base, (order) => ({ ...order, categoryAllocations: [{ ...order.categoryAllocations[0], reactionUseEnabled: false }] }));
  assert.equal((await disabled.send(1, { admin: true, customerAllowance: true })).statusCode, 403);
  const expired = endpoint({ ...base, categoryAllocations: [{ ...base.categoryAllocations[0], expiredAt: "2000-01-01" }] });
  assert.equal((await expired.send(1, { admin: true, customerAllowance: true })).statusCode, 403);
  assert.equal(disabled.jobs.length + expired.jobs.length, 0);
});

const pgRuntime = new URL("../output/category-transfer-test/node_modules/@electric-sql/pglite/dist/index.js", import.meta.url);
test("member-check upserts preserve current reaction reservations and their progress in PostgreSQL", { skip: !fs.existsSync(fileURLToPath(pgRuntime)) }, async () => {
  const { PGlite } = await import(pgRuntime.href);
  const db = new PGlite();
  try {
    await db.exec("CREATE TABLE tracked_orders (uniqid text PRIMARY KEY, payload jsonb NOT NULL)");
    const current = { ...structuredClone(base), reactionSettingsRevision: 5, reactionDisabled: true, reactionDisabledAt: "2026-11-20T12:00:00Z", reactionEnabledAt: "2026-11-20T10:00:00Z", reactionFirstDayLimit: 500, reactionQuotaMode: "rolling", reactionQuotaAnchorAt: "2026-11-20T11:00:00Z", reactionLimitUpdates: [{ dailyLimit: 50, updatedAt: "2026-11-20T10:00:00Z" }], reactionRequests: [request(["completed", "pending"])] };
    await db.query("INSERT INTO tracked_orders VALUES ($1, $2::jsonb)", [current.uniqid, JSON.stringify(current)]);
    const stale = { ...structuredClone(base), added: 99, reactionDailyLimit: 0, reactionRequests: [] };
    const saved = await db.query(`INSERT INTO tracked_orders VALUES ($1, $2::jsonb)
      ON CONFLICT (uniqid) DO UPDATE SET payload = EXCLUDED.payload || ${CUSTOMER_REACTION_SAVE_FIELDS_SQL} RETURNING payload`, [stale.uniqid, JSON.stringify(stale)]);
    assert.equal(saved.rows[0].payload.added, 99, "member-check/delivery changes still save");
    assert.equal(saved.rows[0].payload.reactionDailyLimit, 50);
    assert.equal(saved.rows[0].payload.reactionSettingsRevision, 5);
    assert.deepEqual(saved.rows[0].payload.reactionRequests, current.reactionRequests);
    assert.equal(saved.rows[0].payload.reactionEnabledAt, current.reactionEnabledAt);
    assert.equal(saved.rows[0].payload.reactionFirstDayLimit, 500);
    assert.equal(saved.rows[0].payload.reactionQuotaMode, current.reactionQuotaMode);
    assert.equal(saved.rows[0].payload.reactionQuotaAnchorAt, current.reactionQuotaAnchorAt);
    assert.equal(saved.rows[0].payload.reactionDisabled, true);
    assert.equal(saved.rows[0].payload.reactionDisabledAt, current.reactionDisabledAt);
    assert.deepEqual(saved.rows[0].payload.reactionLimitUpdates, current.reactionLimitUpdates);
    await db.query("UPDATE tracked_orders SET payload = jsonb_set(payload, '{reactionDisabled}', 'false'::jsonb) WHERE uniqid = $1", [current.uniqid]);
    const reenabled = await db.query(`INSERT INTO tracked_orders VALUES ($1, $2::jsonb) ON CONFLICT (uniqid) DO UPDATE SET payload = EXCLUDED.payload || ${CUSTOMER_REACTION_SAVE_FIELDS_SQL} RETURNING payload`, [current.uniqid, JSON.stringify(current)]);
    assert.equal(reenabled.rows[0].payload.reactionDisabled, false, "stale disabled snapshots cannot undo re-enabling");
  } finally { await db.close(); }
});


test("midnight renews daily counters without removing older customer history", () => {
  const order = { ...base, reactionRequests: [
    { ...request(["completed"], "2026-11-19T20:00:00Z"), id: "older" },
    { ...request(["completed", "pending", "failed", "cancelled"]), id: "yesterday" },
    { ...request(["pending"], undefined, "admin"), id: "private-admin" }
  ] };
  const original = structuredClone(order);
  const before = getCustomerReactionSummary(order, now);
  const after = getCustomerReactionSummary(order, now + 1000);
  assert.equal(before.used, 2); assert.equal(before.completed, 1); assert.equal(before.failed, 1);
  assert.equal(after.used, 0); assert.equal(after.completed, 0); assert.equal(after.failed, 0); assert.equal(after.remaining, 50);
  assert.deepEqual(after.requests, before.requests);
  assert.deepEqual(after.requests.map(row => row.id), ["older", "yesterday"]);
  assert.equal(after.requests[1].completedCount, 1); assert.equal(after.requests[1].failedCount, 1); assert.equal(after.requests[1].cancelledCount, 1);
  assert.equal(after.totalUsed, 3);
  assert.ok(!JSON.stringify(after.requests).includes("private-member")); assert.ok(!JSON.stringify(after.requests).includes("assignments"));
  assert.ok(!JSON.stringify(after.requests).includes("private-admin")); assert.deepEqual(order, original);
});

test("today's quota uses quotaDay while previous-day pending requests remain in history", () => {
  const old = { ...request(["pending"]), id: "overnight", quotaDay: "2026-11-20" };
  const current = { ...request(["completed", "pending", "failed", "cancelled"]), id: "new-day", quotaDay: "2026-11-21" };
  const order = { ...base, reactionRequests: [old, current] };
  const summary = getCustomerReactionSummary(order, now + 1000);
  assert.deepEqual(summary.requests.map(row => row.id), ["overnight", "new-day"]);
  assert.equal(summary.used, 2); assert.equal(summary.remaining, 48); assert.equal(summary.completed, 1); assert.equal(summary.failed, 1);
  old.assignments[0].reactionState = "cancelled";
  const cancelled = getCustomerReactionSummary(order, now + 2000);
  assert.equal(cancelled.requests[0].cancelledCount, 1); assert.equal(cancelled.used, 2); assert.equal(cancelled.remaining, 48);
  const changed = planCustomerReactionSettings(order, 100, now + 2000);
  assert.equal(getCustomerReactionSummary(changed, now + 2000).requests.length, 2);
  assert.equal(getCustomerReactionSummary(changed, now + 2000).remaining, 98);
});

test("legacy requests without quotaDay retain their history and use the Türkiye midnight boundary", () => {
  const order = { ...base, reactionRequests: [
    { ...request(["completed"], "2026-11-20T20:59:59.999Z"), id: "before-midnight" },
    { ...request(["pending"], "2026-11-20T21:00:00.000Z"), id: "after-midnight" }
  ] };
  const summary = getCustomerReactionSummary(order, now + 1000);
  assert.equal(summary.requests.length, 2); assert.equal(summary.used, 1); assert.equal(summary.completed, 0); assert.equal(summary.remaining, 49);
});
