import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { getCommunitySpeedPresetDelay, getCommunitySpeedLabel } from "../shared/community-speed.mjs";

const source = fs.readFileSync(new URL("../src/pages/PublicOrderPage.tsx", import.meta.url), "utf8");
const ast = ts.createSourceFile("PublicOrderPage.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const functions = [];
function visit(node) {
  if (ts.isFunctionDeclaration(node) && ["handleUpdateDelay", "applyDelayChange"].includes(node.name?.text)) functions.push(node.getText(ast));
  ts.forEachChild(node, visit);
}
visit(ast);
assert.equal(functions.length, 2);
const code = ts.transpileModule(functions.join("\n"), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;

function fixture(patch = {}) {
  const calls = [], errors = [];
  const scope = {
    uniqid: "order-a", isTerminalStatus: false, isInvitesPaused: false, isBoostOrder: false, isCommunityOrder: true,
    totalMembers: 500, delayDraft: "45", pendingDelayChange: null, status: { delay: 300 },
    delayUpdateInFlightRef: { current: false }, delayUpdateCooldownUntilRef: { current: 0 },
    getCommunitySpeedPresetDelay, getCommunitySpeedLabel, DELAY_UPDATE_COOLDOWN_SECONDS: 60,
    toast: { error: error => errors.push(error), success() {} },
    setPendingDelayChange: value => { scope.pendingDelayChange = value; },
    setStatus: update => { scope.status = update(scope.status); },
    setUpdatingDelay: value => { scope.updatingDelay = value; },
    setDelayUpdateCooldown() {}, syncDelayUpdateCooldown() {},
    updatePublicOrderDelay: async (...args) => { calls.push(args); if (scope.apiError) throw Error("Update failed"); await scope.apiWait; },
    getPublicOrderStatus: async () => scope.status,
    mergeOrderStatus: (current, next) => ({ ...current, ...next }), ...patch
  };
  vm.createContext(scope); vm.runInContext(code, scope);
  return { scope, calls, errors };
}
const flush = () => new Promise(resolve => setImmediate(resolve));

test("only member orders strictly above 250 require confirmation for preset and custom updates", async () => {
  for (const profile of ["safe", "balanced", "balanced2", "fast", "custom"]) {
    for (const totalMembers of [249, 250, 251, 1000]) {
      const { scope, calls } = fixture({ totalMembers });
      scope.handleUpdateDelay(profile); await flush();
      if (totalMembers > 250) {
        assert.equal(calls.length, 0); assert.ok(scope.pendingDelayChange);
        assert.equal(scope.status.delay, 300);
        assert.equal(scope.pendingDelayChange.speedProfile, profile);
      } else { assert.equal(calls.length, 1); assert.equal(scope.pendingDelayChange, null); }
    }
  }
  const { scope, calls } = fixture({ isBoostOrder: true, isCommunityOrder: false });
  scope.handleUpdateDelay(); await flush();
  assert.equal(scope.pendingDelayChange, null); assert.equal(calls.length, 1);
});

test("dismissal sends nothing; confirmation uses the reviewed delay even if the input changes", async () => {
  const { scope, calls } = fixture();
  scope.handleUpdateDelay();
  scope.setPendingDelayChange(null); await flush();
  assert.equal(calls.length, 0); assert.equal(scope.status.delay, 300);
  scope.handleUpdateDelay();
  scope.delayDraft = "900";
  await scope.applyDelayChange(scope.pendingDelayChange);
  assert.deepEqual(calls, [["order-a", 45, "custom"]]);
  assert.equal(scope.status.delay, 45); assert.equal(scope.pendingDelayChange, null);
});

test("confirmation rechecks eligibility and cannot update a different order", async () => {
  for (const patch of [{ isTerminalStatus: true }, { isInvitesPaused: true },
    { uniqid: "order-b" }, { delayUpdateInFlightRef: { current: true } },
    { delayUpdateCooldownUntilRef: { current: Date.now() + 60_000 } }]) {
    const { scope, calls } = fixture();
    scope.handleUpdateDelay("fast");
    const change = scope.pendingDelayChange;
    Object.assign(scope, patch);
    await scope.applyDelayChange(change);
    assert.equal(calls.length, 0);
  }
});

test("duplicate confirms send once; failure preserves the review and permits retry", async () => {
  let release;
  const { scope, calls, errors } = fixture({ apiWait: new Promise(resolve => { release = resolve; }) });
  scope.handleUpdateDelay("fast");
  const change = scope.pendingDelayChange;
  const first = scope.applyDelayChange(change);
  const second = scope.applyDelayChange(change);
  assert.equal(calls.length, 1);
  release(); await Promise.all([first, second]);
  assert.equal(scope.pendingDelayChange, null);
  const failure = fixture({ apiError: true });
  failure.scope.handleUpdateDelay();
  await failure.scope.applyDelayChange(failure.scope.pendingDelayChange);
  assert.ok(failure.scope.pendingDelayChange); assert.equal(failure.scope.updatingDelay, false);
  assert.equal(failure.scope.delayUpdateInFlightRef.current, false);
  assert.equal(failure.errors.length, 1); assert.equal(errors.length, 0);
});

test("invalid delays and locked orders never open a warning or submit", async () => {
  for (const patch of [{ delayDraft: "invalid" }, { delayDraft: "-5" }, { uniqid: "" },
    { isTerminalStatus: true }, { isInvitesPaused: true }, { delayUpdateInFlightRef: { current: true } }]) {
    const { scope, calls } = fixture(patch);
    scope.handleUpdateDelay(); await flush();
    assert.equal(scope.pendingDelayChange, null); assert.equal(calls.length, 0);
  }
});
