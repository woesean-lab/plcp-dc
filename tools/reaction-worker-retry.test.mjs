import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.createSourceFile("index.mjs", fs.readFileSync(new URL("../server/index.mjs", import.meta.url), "utf8"), ts.ScriptTarget.Latest, true);
const worker = source.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === "processCommunityReactionJobsUnlocked");
assert.ok(worker);

function fixture(memberIds = ["missing"]) {
  let clock = 0;
  const jobs = memberIds.map((discord_user_id, index) => ({ order_id: "order", request_id: "request", discord_user_id, emoji: "🔥", attempts: 0, status: "web_pending", nextAt: 0, index }));
  const accounts = [];
  const results = [];
  const runtimes = new Map();
  const pool = { async query(sql, args = []) {
    if (sql.includes("SELECT order_id, request_id")) {
      const rows = jobs.filter(job => ["web_pending", "web_processing"].includes(job.status) && job.nextAt <= clock)
        .sort((a, b) => sql.includes("ORDER BY next_attempt_at") ? a.nextAt - b.nextAt || a.index - b.index : a.index - b.index)
        .slice(0, Number(sql.match(/LIMIT (\d+)/)?.[1] ?? Infinity)).map(job => ({ ...job }));
      return { rows, rowCount: rows.length };
    }
    if (sql.includes("FROM discord_onliner_runtime")) return { rows: [] };
    if (sql.includes("FROM discord_onliner_worker_state")) return { rows: [] };
    if (sql.includes("SELECT payload FROM tracked_orders")) return { rows: [{ payload: { reactionRequests: [{ id: "request" }] } }] };
    if (sql.includes("UPDATE community_reaction_jobs")) {
      const job = jobs.find((item) => item.discord_user_id === args[2]);
      if (sql.includes("RETURNING order_id")) { job.status = "web_processing"; job.nextAt = clock + 5 * 60_000; return { rows: [{ order_id: "order" }], rowCount: 1 }; }
      job.status = sql.includes("status = 'completed'") ? "completed" : args[4];
      if (job.status === "web_pending") job.nextAt = clock + (sql.includes("15 seconds") ? 15_000 : 60_000);
      if (sql.includes("attempts = attempts + 1")) job.attempts++;
      return { rows: [], rowCount: 1 };
    }
    throw new Error(`Unexpected SQL: ${sql}`);
  } };
  const run = vm.runInNewContext(`(${worker.getText(source)})`, {
    pool, discordOnlinerWorkerCurrentConfig: { accounts }, discordOnlinerRuntimes: runtimes,
    discordOnlinerWorkerHeartbeatMs: 1000, WebSocket: { OPEN: 1 },
    updateCommunityReactionResult: async (job, fields) => { results.push({ id: job.discord_user_id, ...fields }); },
    sendHumanizerDiscordRequest: async () => ({ response: { ok: true } }),
    appendDiscordOnlinerLog() {}
  });
  return { jobs, results, run, advance(ms) { clock += ms; }, connect(memberId) {
    const id = `account-${memberId}`;
    accounts.push({ id, discordUserId: memberId });
    runtimes.set(id, { bot: { id: memberId }, state: "connected", socket: { readyState: 1 } });
  } };
}

test("an unmatched account exhausts six checks instead of remaining pending forever", async () => {
  const view = fixture();
  for (let attempt = 1; attempt <= 6; attempt++) {
    await view.run();
    assert.equal(view.jobs[0].attempts, attempt);
    assert.equal(view.jobs[0].status, attempt < 6 ? "web_pending" : "failed");
    view.advance(15_000);
  }
  const last = view.results.at(-1);
  assert.equal(last.reactionState, "failed");
  assert.ok(last.reactionCompletedAt);
  assert.match(last.reactionDetails, /account is unavailable/);
  await view.run();
  assert.equal(view.results.length, 6, "terminal jobs are not retried");
});

test("a temporarily missing account can connect and complete on the next check", async () => {
  const view = fixture();
  await view.run();
  view.connect("missing");
  view.advance(15_000);
  await view.run();
  assert.equal(view.jobs[0].status, "completed");
  assert.equal(view.results.at(-1).reactionState, "completed");
});

test("one unmatched member does not prevent a healthy member from reacting", async () => {
  const view = fixture(["missing", "healthy"]);
  view.connect("healthy");
  await view.run();
  assert.equal(view.jobs[0].status, "web_pending");
  assert.equal(view.jobs[1].status, "web_pending");
  await view.run();
  assert.equal(view.jobs[1].status, "completed");
});

test("a due retry cannot repeatedly jump ahead of jobs that have waited longer", async () => {
  const view = fixture(["older-retry", "ready"]);
  view.connect("ready");
  await view.run();
  view.advance(20_000);
  await view.run();
  assert.equal(view.jobs[0].attempts, 1);
  assert.equal(view.jobs[1].status, "completed");
  assert.ok(view.results.some(result => result.id === "ready" && /Sending this member/.test(result.reactionDetails)), "processing is published before the Discord request");
});

const runtime = new URL("../output/category-transfer-test/node_modules/@electric-sql/pglite/dist/index.js", import.meta.url);
test("PostgreSQL selects just the earliest ready job and preserves future processing leases", { skip: !fs.existsSync(runtime) }, async () => {
  const { PGlite } = await import(runtime.href);
  const db = new PGlite();
  try {
    await db.exec(`CREATE TABLE community_reaction_jobs (
      order_id TEXT, request_id TEXT, discord_user_id TEXT, account_id TEXT, channel_id TEXT, message_id TEXT, emoji TEXT,
      attempts INTEGER DEFAULT 0, status TEXT, created_at TIMESTAMPTZ, next_attempt_at TIMESTAMPTZ
    );
    INSERT INTO community_reaction_jobs (order_id,status,created_at,next_attempt_at) VALUES
      ('old-retry','web_pending',NOW()-INTERVAL '1 hour',NOW()-INTERVAL '1 second'),
      ('waiting','web_pending',NOW()-INTERVAL '10 minutes',NOW()-INTERVAL '10 minutes'),
      ('in-flight','web_processing',NOW()-INTERVAL '2 hours',NOW()+INTERVAL '1 minute'),
      ('finished','completed',NOW()-INTERVAL '3 hours',NOW()-INTERVAL '3 hours');`);
    const statement = worker.body.statements.find(node => ts.isVariableStatement(node) && node.declarationList.declarations[0].name.getText(source) === "jobs");
    const sql = statement.declarationList.declarations[0].initializer.expression.arguments[0].text;
    const result = await db.query(sql);
    assert.deepEqual(result.rows.map(row => row.order_id), ["waiting"]);
  } finally { await db.close(); }
});
