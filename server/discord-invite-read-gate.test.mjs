import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createDiscordInviteRateLimitError, createDiscordInviteReadGate, DISCORD_INVITE_COOLDOWN_STORAGE_SQL, discordInviteCooldownUntil } from "./discord-invite-read-gate.mjs";

const pgRuntime = new URL("../output/category-transfer-test/node_modules/@electric-sql/pglite/dist/index.js", import.meta.url);

function reply(status = 200, payload = {}, headers = {}) {
  return { response: { status, ok: status >= 200 && status < 300, headers: new Headers(headers) }, payload };
}

test("concurrent and immediately repeated reads of one invite share a response", async () => {
  let clock = 1_000;
  const gate = createDiscordInviteReadGate({ now: () => clock });
  const calls = [];
  const read = async pathname => {
    calls.push(pathname);
    return reply(200, { age: calls.length });
  };
  const options = { headers: { Authorization: "Bot example" } };
  const first = gate.read("/invites/example?with_expiration=true", options, read);
  const second = gate.read("invites/example?with_counts=true&with_expiration=true", options, read);
  assert.strictEqual(await first, await second);
  assert.strictEqual(await gate.read("invites/example?with_expiration=true", options, read), await first);
  assert.deepEqual(calls, ["invites/example?with_counts=true&with_expiration=true"]);

  clock += 1_000;
  assert.deepEqual((await gate.read("invites/example?with_expiration=true", options, read)).payload, { age: 2 });
});

test("a live 429 blocks queued reads in its own authorization scope only", async () => {
  let clock = 1_000;
  const gate = createDiscordInviteReadGate({ now: () => clock });
  const bot = { headers: { Authorization: "Bot first" } };
  const otherBot = { headers: { Authorization: "Bot second" } };
  let release;
  const hanging = new Promise(resolve => { release = resolve; });
  const first = gate.read("invites/shared", bot, () => hanging);
  const same = gate.read("invites/shared?with_counts=true", bot, () => assert.fail("Duplicate network request"));
  const queued = gate.read("invites/other", bot, () => assert.fail("Request attempted during cooldown"));
  const blocked = assert.rejects(queued, { statusCode: 429, retryAfterSeconds: 1338, expose: true });

  const other = gate.read("invites/shared", otherBot, async () => reply(200, { scope: "other bot" }));
  const anonymous = gate.read("invites/shared", {}, async () => reply(200, { scope: "anonymous" }));
  assert.deepEqual((await other).payload, { scope: "other bot" });
  assert.deepEqual((await anonymous).payload, { scope: "anonymous" });

  const limited = reply(429, { retry_after: 1_337.5 });
  release(limited);
  assert.strictEqual(await first, limited);
  assert.strictEqual(await same, limited);
  await blocked;
  await assert.rejects(gate.read("invites/shared", bot, () => assert.fail("Request attempted during cooldown")), { statusCode: 429 });

  clock += 1_337_500;
  assert.equal((await gate.read("invites/shared", bot, async () => reply())).response.status, 200);
});

test("a cached wait identifies its upstream response without recording credentials or invite codes", async () => {
  const now = Date.parse("2026-12-12T00:00:00Z");
  const gate = createDiscordInviteReadGate({ now: () => now });
  const options = { headers: { Authorization: "Bot private-token" } };
  const read = { "Retry-After": "76515", "X-RateLimit-Scope": "shared", "X-RateLimit-Reset-After": "15" };
  await gate.read("invites/private-code", options, async () => reply(429, { retry_after: 76514.5 }, read));

  await assert.rejects(gate.read("invites/private-code", options, () => assert.fail("Request attempted during cooldown")), {
    statusCode: 429,
    retryAfterSeconds: 76515,
    inviteCooldown: {
      authentication: "authenticated",
      upstreamStatus: 429,
      scope: "shared",
      receivedAt: new Date(now).toISOString(),
      retryAt: new Date(now + 76_515_000).toISOString(),
      retryAfterHeaderSeconds: 76515,
      retryAfterBodySeconds: 76514.5,
      resetAfterSeconds: 15,
      resetEpochSeconds: null,
      rateLimitKind: "discord-shared"
    }
  });

  await gate.read("invites/private-code", {}, async () => reply(200, {}, { "X-RateLimit-Remaining": "0", "X-RateLimit-Reset-After": "30" }));
  await assert.rejects(gate.read("invites/another", {}, () => assert.fail("Request attempted during cooldown")), error => {
    assert.equal(error.inviteCooldown.authentication, "anonymous");
    assert.equal(error.inviteCooldown.upstreamStatus, 200);
    assert.equal(error.inviteCooldown.resetAfterSeconds, 30);
    return true;
  });
});

test("only real upstream 429s report allowlisted diagnostics once", async () => {
  const seen = [];
  const now = Date.parse("2026-12-12T22:02:01.967Z");
  const gate = createDiscordInviteReadGate({ now: () => now, onUpstreamRateLimit: details => seen.push(details) });
  const authorization = { headers: { Authorization: "Bot private-token" } };
  const rateLimited = {
    ...reply(429, { code: 20028, global: false, retry_after: 645, message: "upstream-private-data" }, {
      "Retry-After": "645", "X-RateLimit-Scope": "shared", "X-RateLimit-Global": "true",
      "Content-Type": "Application/Problem+JSON; charset=UTF-8", "CF-Ray": "89ab01cd23ef4567-IST",
      "CF-Error-Type": "1015", "CF-Error-Origin": "edge-private-data", "X-Extra": "header-private-data"
    }),
    nonJsonResponse: false
  };
  const first = gate.read("invites/private-code", authorization, async () => rateLimited);
  const shared = gate.read("invites/private-code", authorization, () => assert.fail("Duplicate network request"));
  assert.strictEqual(await first, rateLimited);
  assert.strictEqual(await shared, rateLimited);
  await assert.rejects(gate.read("invites/another", authorization, () => assert.fail("Cooldown incorrectly triggered a request")), { statusCode: 429 });
  await gate.read("invites/success", {}, async () => reply(200, {}, { "X-RateLimit-Remaining": "0", "X-RateLimit-Reset-After": "5" }));

  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0], {
    authentication: "authenticated",
    upstreamStatus: 429,
    scope: "shared",
    receivedAt: new Date(now).toISOString(),
    retryAt: new Date(now + 645_000).toISOString(),
    retryAfterHeaderSeconds: 645,
    retryAfterBodySeconds: 645,
    resetAfterSeconds: null,
    resetEpochSeconds: null,
    discordGlobalHeader: true,
    discordGlobalBody: false,
    nonJsonResponse: false,
    discordCode: 20028,
    responseType: "json",
    cloudflareRay: "89ab01cd23ef4567-IST",
    cloudflareErrorCode: 1015,
    cloudflareErrorOrigin: true,
    rateLimitKind: "conflicting"
  });
  assert.doesNotMatch(JSON.stringify(seen), /private|authorization|scope_key/i);
});

test("a Ray ID alone does not show error origin, while a structured Cloudflare error does", async () => {
  const events = [];
  const gate = createDiscordInviteReadGate({ now: () => 1_000, onUpstreamRateLimit: details => events.push(details) });
  await gate.read("invites/transit", {}, async () => ({
    ...reply(429, { error_code: 1015 }, { "CF-Ray": "123456789abcdef0-IST", "Content-Type": "text/html" }),
    nonJsonResponse: true
  }));
  await gate.read("invites/edge", { headers: { Authorization: "Bot example" } }, async () => reply(429,
    { cloudflare_error: true, error_code: 1015 }, { "CF-Ray": "not-a-ray-value" }));

  assert.equal(events[0].cloudflareRay, "123456789abcdef0-IST");
  assert.equal(events[0].responseType, "html");
  assert.equal(events[0].nonJsonResponse, true);
  assert.equal(Object.hasOwn(events[0], "cloudflareErrorOrigin"), false);
  assert.equal(Object.hasOwn(events[0], "cloudflareErrorCode"), false);
  assert.equal(events[0].rateLimitKind, "unknown");
  assert.equal(Object.hasOwn(events[1], "cloudflareRay"), false);
  assert.equal(events[1].cloudflareErrorCode, 1015);
  assert.equal(events[1].cloudflareErrorOrigin, true);
  assert.equal(events[1].rateLimitKind, "cloudflare-rate-limit");
});

test("Discord scope and global signals classify the response without guessing a counting key", async () => {
  const bot = { headers: { Authorization: "Bot example" } };
  const cases = [
    [bot, { global: false }, { "X-RateLimit-Scope": "user" }, "discord-user"],
    [bot, { global: false }, { "X-RateLimit-Scope": "shared" }, "discord-shared"],
    [bot, { global: true }, { "X-RateLimit-Scope": "global", "X-RateLimit-Global": "true" }, "discord-global-authenticated"],
    [bot, { global: true }, {}, "discord-global-authenticated"],
    [{}, {}, { "X-RateLimit-Global": "true" }, "discord-global-ip"],
    [{}, { global: false }, {}, "unknown"],
    [bot, { global: false }, { "X-RateLimit-Scope": "global" }, "conflicting"],
    [bot, { global: true }, { "X-RateLimit-Global": "false" }, "conflicting"],
    [bot, {}, { "X-RateLimit-Scope": "user", "CF-Error-Origin": "edge" }, "conflicting"],
    [bot, { cloudflare_error: true, error_code: 1015 }, { "CF-Error-Type": "1006" }, "conflicting"],
    [bot, {}, { "CF-Error-Origin": "edge" }, "cloudflare-error"]
  ];
  for (const [options, payload, headers, expected] of cases) {
    let rateLimit;
    const gate = createDiscordInviteReadGate({ now: () => 1_000, onUpstreamRateLimit: details => { rateLimit = details; } });
    await gate.read("invites/example", options, async () => reply(429, payload, headers));
    assert.equal(rateLimit.rateLimitKind, expected, JSON.stringify({ headers, payload }));
  }
});

test("only recognized Cloudflare HTML markers distinguish an explicit IP block from a rate rule", async () => {
  const cases = [
    [1006, {}, "cloudflare-ip-block"],
    [1007, {}, "cloudflare-ip-block"],
    [1008, {}, "cloudflare-ip-block"],
    [1106, {}, "cloudflare-ip-block"],
    [1015, { "CF-Error-Type": "1015" }, "cloudflare-rate-limit"],
    [1015, { "CF-Error-Type": "1006" }, "conflicting"],
    [1234, {}, "unknown"],
    ["1015", {}, "unknown"]
  ];
  for (const [cloudflareHtmlErrorCode, headers, expected] of cases) {
    let rateLimit;
    const gate = createDiscordInviteReadGate({ now: () => 1_000, onUpstreamRateLimit: details => { rateLimit = details; } });
    await gate.read("invites/example", {}, async () => ({
      ...reply(429, {}, { "Content-Type": "text/html", ...headers }), nonJsonResponse: true, cloudflareHtmlErrorCode
    }));
    assert.equal(rateLimit.rateLimitKind, expected);
    if (expected === "unknown") assert.equal(Object.hasOwn(rateLimit, "cloudflareHtmlErrorCode"), false);
    else assert.equal(rateLimit.cloudflareHtmlErrorCode, cloudflareHtmlErrorCode);
  }
});

test("invite 403s report only explicit Cloudflare IP blocks without starting a cooldown", async () => {
  const reports = [];
  const rateLimits = [];
  const pool = { async query(sql) {
    assert.match(sql, /^SELECT /);
    return { rows: [] };
  } };
  const gate = createDiscordInviteReadGate({
    now: () => 1_000,
    pool,
    onUpstreamIpBlock: details => reports.push(details),
    onUpstreamRateLimit: details => rateLimits.push(details)
  });
  const auth = { headers: { Authorization: "Bot private-token" } };
  const htmlHeaders = { "Content-Type": "text/html", "CF-Ray": "123456789abcdef0-IST" };
  const read = value => gate.read("invites/private-code", auth, async () => value);
  await read({ ...reply(403, {}, htmlHeaders), nonJsonResponse: true });
  await read({ ...reply(403, {}, htmlHeaders), nonJsonResponse: true, cloudflareHtmlErrorCode: 1015 });
  await read({ ...reply(403, {}, { ...htmlHeaders, "CF-Error-Type": "1015" }), nonJsonResponse: true, cloudflareHtmlErrorCode: 1006 });
  assert.equal(reports.length, 0);

  const banned = { ...reply(403, {}, htmlHeaders), nonJsonResponse: true, cloudflareHtmlErrorCode: 1106 };
  assert.strictEqual(await read(banned), banned);
  assert.deepEqual(reports, [{
    authentication: "authenticated",
    upstreamStatus: 403,
    scope: null,
    receivedAt: new Date(1_000).toISOString(),
    nonJsonResponse: true,
    responseType: "html",
    cloudflareRay: "123456789abcdef0-IST",
    cloudflareHtmlErrorCode: 1106,
    rateLimitKind: "cloudflare-ip-block"
  }]);
  assert.equal(rateLimits.length, 0);
  assert.doesNotMatch(JSON.stringify(reports), /private|authorization|scope_key/i);
  assert.equal(await gate.readAuthenticatedCooldown("private-token"), null);
  assert.equal((await read(reply())).response.status, 200);
});

test("authenticated invite cooldowns persist across gates without affecting other credentials", { skip: !existsSync(pgRuntime) }, async t => {
  const { PGlite } = await import(pgRuntime.href);
  const pool = new PGlite();
  t.after(() => pool.close());
  await pool.exec(DISCORD_INVITE_COOLDOWN_STORAGE_SQL);

  const receivedAt = Date.parse("2026-12-12T22:02:01.967Z");
  const retryAt = receivedAt + 70_590_000;
  let clock = receivedAt;
  const newGate = () => createDiscordInviteReadGate({ now: () => clock, pool });
  const authorization = { headers: { Authorization: "Bot private-token" } };
  const limited = reply(429, { message: "Discord rate limited this invite", private: "upstream-private-data" }, { "Retry-After": "70590" });
  assert.strictEqual(await newGate().read("invites/private-code", authorization, async () => limited), limited);

  clock += 23_000;
  const replica = newGate();
  const blocked = () => assert.fail("A new gate sent a Discord request before the stored deadline");
  const expected = {
    statusCode: 429,
    retryAfterSeconds: 70_567,
    inviteCooldown: {
      authentication: "authenticated",
      upstreamStatus: 429,
      scope: null,
      receivedAt: new Date(receivedAt).toISOString(),
      retryAt: new Date(retryAt).toISOString(),
      retryAfterHeaderSeconds: 70_590,
      retryAfterBodySeconds: null,
      resetAfterSeconds: null,
      resetEpochSeconds: null,
      rateLimitKind: "unknown"
    }
  };
  await assert.rejects(replica.read("invites/different-code", authorization, blocked), expected);
  await assert.rejects(newGate().read("invites/private-code", authorization, blocked), expected);

  const otherBot = { headers: { Authorization: "Bot different-token" } };
  assert.equal((await replica.read("invites/private-code", otherBot, async () => reply())).response.status, 200);
  assert.equal((await replica.read("invites/private-code", {}, async () => reply())).response.status, 200);

  const stored = await pool.query("SELECT scope_key, limited_until, details FROM discord_invite_auth_cooldowns");
  assert.equal(stored.rows.length, 1);
  assert.match(stored.rows[0].scope_key, /^[a-f0-9]{64}$/);
  assert.equal(new Date(stored.rows[0].limited_until).toISOString(), expected.inviteCooldown.retryAt);
  assert.deepEqual(stored.rows[0].details, expected.inviteCooldown);
  assert.doesNotMatch(JSON.stringify(stored.rows), /private-token|private-code|upstream-private-data/);
  assert.deepEqual(await replica.readAuthenticatedCooldown(" private-token "), expected.inviteCooldown);
  assert.equal(await replica.readAuthenticatedCooldown("different-token"), null);
  assert.equal(await replica.readAuthenticatedCooldown(""), null);

  await pool.query("UPDATE discord_invite_auth_cooldowns SET details = details || $1::jsonb WHERE scope_key = $2", [
    JSON.stringify({
      scope: "upstream-private-data", retryAt: "2099-01-01", rateLimitKind: "cloudflare-ip-block",
      discordGlobalBody: false, cloudflareRay: "unsafe-upstream-private-data", cloudflareErrorOrigin: "edge-private-data",
      authorization: "private-token", invite: "private-code"
    }), stored.rows[0].scope_key
  ]);
  assert.deepEqual(await replica.readAuthenticatedCooldown("private-token"), {
    ...expected.inviteCooldown,
    discordGlobalBody: false
  });

  clock = retryAt;
  assert.equal(await replica.readAuthenticatedCooldown("private-token"), null);
  assert.equal((await replica.read("invites/private-code", authorization, async () => reply())).response.status, 200);

  const { promise: shorterStarted, resolve: markShorterStarted } = Promise.withResolvers();
  const { promise: shorterResponse, resolve: replyWithShorterWait } = Promise.withResolvers();
  const shorterRead = newGate().read("invites/one", authorization, () => {
    markShorterStarted();
    return shorterResponse;
  });
  await Promise.race([shorterStarted, shorterRead]);
  try {
    await newGate().read("invites/two", authorization, async () => reply(429, {}, { "Retry-After": "90" }));
  } finally {
    replyWithShorterWait(reply(429, {}, { "Retry-After": "30" }));
  }
  await shorterRead;

  await assert.rejects(newGate().read("invites/three", authorization, blocked), error => {
    assert.equal(error.retryAfterSeconds, 90);
    assert.equal(error.inviteCooldown.retryAfterHeaderSeconds, 90);
    assert.equal(error.inviteCooldown.retryAt, new Date(clock + 90_000).toISOString());
    return true;
  });
});

test("only a confirmed unknown invite is cached for one minute", async () => {
  let clock = 1_000;
  const gate = createDiscordInviteReadGate({ now: () => clock });
  const missing = reply(404, { code: 10006 });
  const cacheMiss = () => assert.fail("Confirmed unknown invite was rechecked before expiry");
  assert.strictEqual(await gate.read("invites/deleted", {}, async () => missing), missing);
  clock += 59_999;
  assert.strictEqual(await gate.read("invites/deleted", {}, cacheMiss), missing);
  assert.equal((await gate.read("invites/another", {}, async () => reply())).response.status, 200);
  assert.equal((await gate.read("invites/deleted", { headers: { Authorization: "Bot example" } }, async () => reply())).response.status, 200);
  clock += 1;
  assert.equal((await gate.read("invites/deleted", {}, async () => reply())).response.status, 200);

  for (const transient of [reply(404), reply(404, { code: 10004 }), reply(502, { code: 10006 })]) {
    clock += 1_000;
    assert.strictEqual(await gate.read("invites/retry", {}, async () => transient), transient);
    assert.equal((await gate.read("invites/retry", {}, async () => reply())).response.status, 200);
  }
});

test("the response cache evicts older entries when it reaches its limit", async () => {
  const gate = createDiscordInviteReadGate({ now: () => 1_000 });
  const missing = reply(404, { code: 10006 });
  for (let index = 0; index < 513; index++) {
    assert.strictEqual(await gate.read(`invites/invite-${index}`, {}, async () => missing), missing);
  }
  assert.strictEqual(await gate.read("invites/invite-512", {}, () => assert.fail("Latest result was evicted")), missing);
  assert.equal((await gate.read("invites/invite-0", {}, async () => reply())).response.status, 200);
});

test("other routes and non-GET invite requests retain their path and bypass the gate", async () => {
  const gate = createDiscordInviteReadGate();
  const perform = async (...args) => args;
  assert.deepEqual(await gate.read("/guilds/example", {}, perform), ["/guilds/example"]);
  assert.deepEqual(await gate.read("/invites/example?with_counts=false", { method: "POST" }, perform), ["/invites/example?with_counts=false"]);
  assert.deepEqual(await gate.read("invites/example", { method: "delete" }, perform), ["invites/example"]);
  let inviteArgs;
  await gate.read("invites/example", {}, async (...args) => { inviteArgs = args; return reply(); });
  assert.deepEqual(inviteArgs, ["invites/example?with_counts=true", true]);
});

test("retry intervals retain fractional precision and take priority over reset headers", () => {
  const now = Date.parse("2026-12-12T00:00:00Z");
  const until = value => discordInviteCooldownUntil(value.response, value.payload, now);
  const resetHeaders = { "X-RateLimit-Reset": String(now / 1_000 + 80_796), "X-RateLimit-Reset-After": "1337.25" };
  assert.equal(until(reply(429, { retry_after: 29.125 }, { ...resetHeaders, "Retry-After": "29.2" })), now + 29_200);
  assert.equal(until(reply(429, { retry_after: 80_796 })), now + 80_796_000);
  assert.equal(until(reply(429, {}, { "Retry-After": "1337.5" })), now + 1_337_500);
  assert.equal(until(reply(429, {}, resetHeaders)), now + 1_337_250);
  assert.equal(until(reply(200, {}, resetHeaders)), 0);
  assert.equal(until(reply(404, {}, { ...resetHeaders, "X-RateLimit-Remaining": "0" })), now + 1_337_250);
  assert.equal(until(reply(429)), now + 60_000);
});

test("absolute reset and retry dates use Discord's clock when available", () => {
  const now = Date.parse("2026-12-12T00:00:00Z");
  const serverNow = now + 22 * 3_600_000;
  const date = new Date(serverNow).toUTCString();
  const until = value => discordInviteCooldownUntil(value.response, value.payload, now);
  assert.equal(until(reply(429, {}, { Date: date, "X-RateLimit-Reset": String(serverNow / 1_000 + 30.25) })), now + 30_250);
  assert.equal(until(reply(429, {}, { Date: date, "Retry-After": new Date(serverNow + 30_000).toUTCString() })), now + 30_000);
  assert.equal(until(reply(429, {}, { "Retry-After": new Date(now + 30_000).toUTCString() })), now + 30_000);
});

test("rate-limit errors expose precise retry seconds and readable long waits", () => {
  const now = 1_000;
  assert.match(createDiscordInviteRateLimitError(now + 125, now).message, /1s/);
  const error = createDiscordInviteRateLimitError(now + 80_796_000, now);
  assert.equal(error.statusCode, 429);
  assert.equal(error.retryAfterSeconds, 80_796);
  assert.equal(error.expose, true);
  assert.match(error.message, /22h 27m/);
});
