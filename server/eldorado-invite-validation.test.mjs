import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const source = fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
const start = source.indexOf("async function validateEldoradoIntegrationInvite(input) {");
const end = source.indexOf("\nregisterEldoradoIntegrationSettings", start);
assert.ok(start > 0 && end > start);
function validator({ status = "unknown", resolveError } = {}) {
  let checks = 0;
  const scope = {
    extractDiscordInviteCode: invite => String(invite || "").match(/^https:\/\/discord\.gg\/([a-z0-9]+)$/i)?.[1],
    inviteVerificationBotSettings: { resolve: async () => ({}) },
    resolveDiscordInviteWithBot: async () => { if (resolveError) throw resolveError; return { guildId: "guild" }; },
    resolveDiscordInvite: async () => assert.fail("Unexpected second invite resolution"),
    checkDcordBoostMembershipScreening: async () => { checks++; return { status }; },
  };
  vm.runInNewContext(source.slice(start, end) + ";this.validate=validateEldoradoIntegrationInvite;", scope);
  return { validate: scope.validate, get checks() { return checks; } };
}
const request = { kind: "boosts", invite: "https://discord.gg/customer" };
test("a valid invite with unreadable screening fails closed under the normal Boost policy", async () => {
  const f = validator();
  await assert.rejects(f.validate(request), { code: "screening_unavailable", statusCode: 503 });
  assert.equal(f.checks, 1);
});
test("confirmed open screening still requires a bypass invite; closed screening passes", async () => {
  await assert.rejects(validator({ status: "open" }).validate(request), error => error.code === "join_application" && error.statusCode === 409);
  assert.equal((await validator({ status: "closed" }).validate(request)).screening, "closed");
});
test("invalid invites and Discord failures remain failures; members do not run the Boost check", async () => {
  const f = validator();
  await assert.rejects(f.validate({ ...request, invite: "bad" }), error => error.code === "invalid_invite"); assert.equal(f.checks, 0);
  await assert.rejects(validator({ resolveError: { statusCode: 404 } }).validate(request), error => error.code === "invalid_invite");
  const failure = Object.assign(new Error("Discord unavailable"), { statusCode: 503 });
  await assert.rejects(validator({ resolveError: failure }).validate(request), error => error === failure);
  await f.validate({ ...request, kind: "members" }); assert.equal(f.checks, 0);
});
