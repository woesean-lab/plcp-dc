import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { COMMUNITY_INVITE_RESTRICTION_DETAILS_PATTERN } from "../shared/community-invite-restriction.mjs";

const runtime = new URL("../output/category-transfer-test/node_modules/@electric-sql/pglite/dist/index.js", import.meta.url);
const source = fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8");
const ast = ts.createSourceFile("index.mjs", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const code = name => ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(ast);

const guildId = "900000000000000001";
const stockType = "offline";
const typedRestriction = "Discord Add Guild Member failed (HTTP 403, Discord code 40069): Discord rejected the request.";
const pausedInviteMessage = "Invites are currently paused for this server.";
const unknownUser = "Discord Add Guild Member failed (HTTP 404, Discord code 10013): Unknown User.";

test("stock and authorization sync exclude guild invite limits from inactive member failures", { skip: !fs.existsSync(runtime) }, async () => {
  const { PGlite } = await import(runtime.href);
  const database = new PGlite();
  try {
    await database.exec(`
      CREATE TABLE tracked_orders (payload JSONB);
      CREATE TABLE community_oauth_joins (
        discord_user_id TEXT, guild_id TEXT, stock_type TEXT, status TEXT, details TEXT, reserved_order_id TEXT,
        encrypted_access_token TEXT, encrypted_refresh_token TEXT, access_token_expires_at TIMESTAMPTZ,
        authorized_at TIMESTAMPTZ, username TEXT, display_name TEXT, PRIMARY KEY (guild_id, discord_user_id)
      );
    `);
    const pool = { async query(sql, params) {
      const result = await database.query(sql, params);
      return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
    } };
    const cases = [
      { id: "100000000000000001", stockFailure: typedRestriction, expected: "authorized" },
      { id: "100000000000000002", stockFailure: "400002", expected: "authorized" },
      { id: "100000000000000003", stockFailure: pausedInviteMessage, expired: true, expected: "failed" },
      { id: "100000000000000004", historyFailure: typedRestriction, expected: "authorized" },
      { id: "100000000000000005", historyFailure: pausedInviteMessage, expected: "authorized" },
      { id: "100000000000000006", historyFailure: unknownUser, expected: "failed" },
      { id: "100000000000000007", historyFailure: "An unrelated error references item 40069.", expected: "failed" }
    ];
    for (const entry of cases) {
      await pool.query(`INSERT INTO community_oauth_joins
        (discord_user_id, guild_id, stock_type, status, details, reserved_order_id, encrypted_access_token, access_token_expires_at, authorized_at)
        VALUES ($1, $2, $3, $4, $5, 'reservation', $1, NOW() + ($6::int * INTERVAL '1 day'), NOW() - INTERVAL '2 days')`,
      [entry.id, guildId, stockType, entry.stockFailure ? "failed" : "authorized", entry.stockFailure ?? null, entry.expired ? -1 : 1]);
    }
    await pool.query("INSERT INTO tracked_orders VALUES ($1::jsonb)", [JSON.stringify({
      provider: "community", serverId: guildId,
      communityResults: cases.filter(entry => entry.historyFailure).map(entry => ({
        discordUserId: entry.id, state: "failed", details: entry.historyFailure, authorizationStatus: "inactive",
        completedAt: new Date(Date.now() - 86_400_000).toISOString()
      }))
    })]);
    const scope = {
      pool, COMMUNITY_INVITE_RESTRICTION_DETAILS_PATTERN,
      isDiscordGuildId: value => /^\d{17,20}$/.test(value),
      communityOAuthRefreshEarlyMs: 300_000,
      forEachWithConcurrency: (rows, _limit, process) => Promise.all(rows.map(process)),
      decryptCredential: value => value,
      async requestDiscord(path, options) {
        assert.equal(path, "oauth2/@me");
        return { response: { status: 200, ok: true }, payload: { user: { id: options.headers.Authorization.slice("Bearer ".length) } } };
      }
    };
    vm.runInNewContext(`${code("markCommunityFailedDeliveriesInactive")}\n${code("syncCommunityAuthorizations")}`, scope);
    const readStock = async () => (await pool.query("SELECT status, reserved_order_id FROM community_oauth_joins ORDER BY discord_user_id")).rows;

    await scope.markCommunityFailedDeliveriesInactive(pool, guildId);
    const afterLoad = await readStock();
    assert.deepEqual(afterLoad.map(row => row.status), cases.map(entry => entry.expected));
    assert.deepEqual(afterLoad.slice(0, 3).map(row => row.reserved_order_id), [null, null, "reservation"]);

    await pool.query("UPDATE community_oauth_joins SET status = 'authorized' WHERE discord_user_id IN ($1, $2)", [cases[5].id, cases[6].id]);
    await scope.syncCommunityAuthorizations({ guildId }, stockType);
    assert.deepEqual((await readStock()).map(row => row.status), cases.map(entry => entry.expected));
  } finally {
    await database.close();
  }
});
