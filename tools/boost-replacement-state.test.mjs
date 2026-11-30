import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = fs.readFileSync(new URL("../src/lib/order-status.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const scope = { exports: {}, Date };
vm.runInNewContext(code, scope);
const { mergeOrderStatus } = scope.exports;
const order = row => ({ uniqid: "boost-order", provider: "dcord", status: "PROCESS", dcordResults: [row] });
const failed = { token: "old-account", usedTokenId: "old-usage", status: "error", joinStatus: "failed", boostStatus: "failed", boostMessage: "Previous failure", dcordTaskId: "old-task", totalMs: 1234 };
const replacement = { token: "new-account", replacedAt: "2026-11-30T12:00:00Z", status: "queued", joinStatus: "waiting", boostStatus: "waiting", boostMessage: "Waiting for worker." };

test("new replacement resets the old failure, task and timing before its new task starts", () => {
  const merged = mergeOrderStatus(order(failed), order(replacement)).dcordResults[0];
  assert.equal(merged, replacement);
  assert.equal(merged.dcordTaskId, undefined);
  assert.equal(merged.usedTokenId, undefined);
  assert.equal(merged.totalMs, undefined);
  assert.equal(merged.boostMessage, "Waiting for worker.");
});

test("late responses from an old account or previous replacement cannot restore stale failures", () => {
  const pending = { ...replacement, usedTokenId: "new-usage", status: "joining", joinStatus: "joining" };
  for (const stale of [failed, { ...failed, replacedAt: "2026-11-30T11:00:00Z" }]) {
    assert.equal(mergeOrderStatus(order(pending), order(stale)).dcordResults[0], pending);
  }
});

test("ordinary replacement polls advance without retaining the old error or resetting completed delivery", () => {
  const joined = { ...replacement, usedTokenId: "new-usage", status: "joined + boosted", joinStatus: "joined", boostStatus: "boosted", boosted: true, boostCount: 2 };
  const completed = mergeOrderStatus(order(replacement), order(joined)).dcordResults[0];
  assert.equal(completed.boosted, true);
  assert.equal(completed.boostCount, 2);
  assert.equal(mergeOrderStatus(order(completed), order({ ...replacement, usedTokenId: "new-usage" })).dcordResults[0].boosted, true);
});

test("a failed account stays visible until a replacement is actually assigned", () => {
  const updated = { ...failed, boostMessage: "Replacement stock is unavailable." };
  const merged = mergeOrderStatus(order(failed), order(updated)).dcordResults[0];
  assert.equal(merged.status, "error");
  assert.equal(merged.token, failed.token);
  assert.equal(merged.boostMessage, updated.boostMessage);
});
