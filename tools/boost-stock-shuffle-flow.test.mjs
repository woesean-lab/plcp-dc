import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = fs.readFileSync(new URL("../src/pages/HomePage.tsx", import.meta.url), "utf8");
const ast = ts.createSourceFile("HomePage.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const names = new Set(["getSelectedTokens", "applyBoostStockSnapshot", "shuffleSelectedBoostTokens", "removeSelectedBoostTokens", "markSelectedBoostTokensUsed", "handleSaveBoostStock", "refreshBoostStockTokens"]);
const functions = [];
function visit(node) {
  if (ts.isFunctionDeclaration(node) && names.has(node.name?.text)) functions.push(node.getText(ast));
  ts.forEachChild(node, visit);
}
visit(ast);
assert.equal(functions.length, names.size);
const code = ts.transpileModule(functions.join("\n"), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;

function fixture(patch = {}) {
  const calls = [], errors = [];
  const snapshot = { stock: { oneMonth: 3, threeMonth: 1 }, oneMonthTokens: ["match-c", "other", "match-a"], threeMonthTokens: ["three"], usedTokens: [], shuffled: 2 };
  const scope = {
    Error,
    boostTokenLists: { oneMonthTokens: ["match-a", "other", "match-c"], threeMonthTokens: ["three"] },
    selectedBoostTokens: { "1:match-a": true, "1:other": true, "1:match-c": true }, selectedUsedBoostTokens: {}, boostSearch: "match",
    loadingBoostStock: false, boostStockMutationInFlight: { current: false },
    setBoostStock: value => { scope.boostStock = value; },
    setBoostTokenLists: value => { scope.boostTokenLists = value; }, setUsedBoostTokens() {},
    setSelectedBoostTokens: value => { scope.selectedBoostTokens = value; }, setSelectedUsedBoostTokens() {},
    setShufflingBoostTokens: value => { scope.shuffling = value; }, setLoadingBoostStock: value => { scope.loadingBoostStock = value; },
    shuffleBoostStockTokens: async input => { calls.push(input); await scope.wait; if (scope.fail) throw Error("Stock changed"); return snapshot; },
    markBoostStockTokensUsed: async () => { throw Error("Conflicting mark-used request"); },
    deleteBoostStockTokens: async () => { throw Error("Conflicting removal request"); },
    notifySuccess() {}, notifyError: error => errors.push(error),
    boostTokenDrafts: { oneMonthTokens: "new", threeMonthTokens: "" }, removeBoostTokenTwoFactor: false,
    EMPTY_BOOST_TOKEN_DRAFTS: { oneMonthTokens: "", threeMonthTokens: "" },
    setSavingBoostStock() {}, setBoostTokenDrafts() {}, setRemoveBoostTokenTwoFactor() {}, setShowAddTokensModal() {},
    saveBoostStock: async () => ({ stock: snapshot.stock }), getBoostStockTokens: async () => { scope.reads++; return snapshot; }, reads: 0,
    ...patch
  };
  vm.createContext(scope); vm.runInContext(code, scope);
  return { scope, calls, errors };
}

test("shuffle submits selected filtered tokens and preserves selection after applying server order", async () => {
  const { scope, calls } = fixture();
  const selection = scope.selectedBoostTokens;
  await scope.shuffleSelectedBoostTokens(1);
  assert.equal(calls.length, 1); assert.equal(calls[0].duration, 1);
  assert.deepEqual(Array.from(calls[0].tokens), ["match-a", "match-c"]);
  assert.deepEqual(Array.from(scope.boostTokenLists.oneMonthTokens), ["match-c", "other", "match-a"]);
  assert.equal(scope.selectedBoostTokens, selection);
  assert.equal(scope.shuffling, false); assert.equal(scope.boostStockMutationInFlight.current, false);
});

test("in-flight shuffles block duplicate and conflicting mutations; errors retain selection for retry", async () => {
  let release;
  const { scope, calls, errors } = fixture({ wait: new Promise(resolve => { release = resolve; }), fail: true });
  const selection = scope.selectedBoostTokens, before = scope.boostTokenLists;
  const pending = scope.shuffleSelectedBoostTokens(1);
  await scope.shuffleSelectedBoostTokens(1);
  await scope.removeSelectedBoostTokens(1);
  await scope.markSelectedBoostTokensUsed(1);
  assert.equal(calls.length, 1); assert.equal(scope.shuffling, true);
  release(); await pending;
  assert.equal(scope.selectedBoostTokens, selection); assert.equal(scope.boostTokenLists, before);
  assert.deepEqual(errors, ["Stock changed"]); assert.equal(scope.boostStockMutationInFlight.current, false);
  scope.fail = false;
  await scope.shuffleSelectedBoostTokens(1); assert.equal(calls.length, 2);
});

test("loading stock or fewer than two visible selected tokens cannot submit", async () => {
  for (const patch of [{ loadingBoostStock: true }, { boostSearch: "match-a" }, { selectedBoostTokens: {} }]) {
    const { scope, calls } = fixture(patch);
    await scope.shuffleSelectedBoostTokens(1); assert.equal(calls.length, 0);
  }
});

test("adding stock still refreshes the token list after releasing the shared mutation guard", async () => {
  const { scope } = fixture();
  await scope.handleSaveBoostStock({ preventDefault() {} });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(scope.reads, 1); assert.equal(scope.boostStockMutationInFlight.current, false);
});
