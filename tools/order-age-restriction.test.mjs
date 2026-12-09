import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as age from "../shared/discord-age-restriction.mjs";

function sourceFunctions(path, names) {
  const source = fs.readFileSync(new URL(path, import.meta.url), "utf8");
  const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = [];
  function visit(node) { if (ts.isFunctionDeclaration(node) && names.includes(node.name?.text)) found.push(node.getText(ast)); ts.forEachChild(node, visit); }
  visit(ast);
  return ts.transpileModule(found.join("\n"), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText.replace(/^export /gm, "");
}
const home = sourceFunctions("../src/pages/HomePage.tsx", ["submitCreateOrder", "presentCreateOrderWarning", "continueBoostOrderDespiteScreening", "continueOrderDespiteAgeRestriction"]);

test("the real submit flow shows restricted/unknown warnings without submitting an order", async () => {
  for (const ageRestricted of [true, null, undefined]) {
    let submitted = 0;
    const scope = { ...age, Error, isBoostService: () => true, isCommunityService: () => false,
      resolveDiscordGuildInfo: async (_target, options) => { assert.equal(options.fresh, true); return { guildId: "guild", ageRestricted }; },
      createOrder: async () => { submitted++; throw Error("Unexpected submit"); } };
    vm.runInNewContext(home, scope);
    await assert.rejects(scope.submitCreateOrder({ id: "sample", service: "boosts" }), error => error.message === (ageRestricted === true ? age.DISCORD_AGE_RESTRICTION_MESSAGE : age.DISCORD_AGE_RESTRICTION_UNKNOWN_MESSAGE));
    assert.equal(submitted, 0);
  }
  for (const input of [{ ageRestricted: false }, { ageRestricted: true, allowAgeRestricted: true }]) {
    let submitted = 0;
    const sentinel = Error("Request reached create API");
    const scope = { ...age, Error, isBoostService: () => true, isCommunityService: () => false,
      resolveDiscordGuildInfo: async () => ({ guildId: "guild", ageRestricted: input.ageRestricted }),
      createOrder: async payload => { submitted++; assert.equal(payload.allowAgeRestricted, input.allowAgeRestricted); throw sentinel; } };
    vm.runInNewContext(home, scope);
    await assert.rejects(scope.submitCreateOrder({ id: "sample", service: "boosts", allowAgeRestricted: input.allowAgeRestricted }), error => error === sentinel);
    assert.equal(submitted, 1);
  }
});

test("age and Join Application warnings preserve both acknowledgements in either order", async () => {
  const screening = "Membership screening is enabled on this server. Disable the join form before boosting.";
  for (const first of ["age", "screening"]) {
    const scope = { ...age, Error, creating: false, BOOST_MEMBERSHIP_SCREENING_MESSAGE: screening,
      isBoostService: () => true, notifyError: error => assert.fail(error),
      setCreating: value => { scope.creating = value; },
      setAgeRestrictionPending: value => { scope.ageRestrictionPending = value; },
      setBoostScreeningPendingPayload: value => { scope.boostScreeningPendingPayload = value; } };
    vm.runInNewContext(home, scope);
    scope.presentCreateOrderWarning(Error(first === "age" ? age.DISCORD_AGE_RESTRICTION_MESSAGE : screening), { id: "sample", service: "boosts" });
    let attempts = 0;
    scope.submitCreateOrder = async payload => {
      attempts++;
      if (attempts === 1) throw Error(first === "age" ? screening : age.DISCORD_AGE_RESTRICTION_MESSAGE);
      assert.equal(payload.allowAgeRestricted, true); assert.equal(payload.allowMembershipScreening, true);
    };
    await scope[first === "age" ? "continueOrderDespiteAgeRestriction" : "continueBoostOrderDespiteScreening"]();
    await scope[first === "age" ? "continueBoostOrderDespiteScreening" : "continueOrderDespiteAgeRestriction"]();
    assert.equal(attempts, 2); assert.equal(scope.ageRestrictionPending, null); assert.equal(scope.boostScreeningPendingPayload, null);
  }
});

test("fresh invite resolution replaces cached age data and guild IDs also use the server check", async () => {
  let calls = 0;
  const scope = { ...age, URL, Map, Error, fetch: async (_path, request) => {
    calls++;
    const value = JSON.parse(request.body).value;
    return { ok: true, json: async () => ({ guildId: "111111111111111111", nsfwLevel: value === "111111111111111111" ? 1 : calls === 1 ? 0 : 3 }) };
  } };
  const code = sourceFunctions("../src/lib/discord.ts", ["isGuildId", "normalizeGuildName", "extractDiscordInviteCode", "resolveDiscordGuildInfo"]);
  vm.runInNewContext("const inviteResolutionCache=new Map();\n" + code, scope);
  assert.equal((await scope.resolveDiscordGuildInfo("sample")).ageRestricted, false);
  assert.equal((await scope.resolveDiscordGuildInfo("sample")).ageRestricted, false); assert.equal(calls, 1);
  assert.equal((await scope.resolveDiscordGuildInfo("sample", { fresh: true })).ageRestricted, true); assert.equal(calls, 2);
  assert.equal((await scope.resolveDiscordGuildInfo("111111111111111111")).ageRestricted, true); assert.equal(calls, 3);
});
