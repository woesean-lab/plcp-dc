import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const source = ts.createSourceFile("index.mjs", fs.readFileSync(new URL("../server/index.mjs", import.meta.url), "utf8"), ts.ScriptTarget.Latest, true);
const handler = ts.createSourceFile("community-reaction-message.mjs", fs.readFileSync(new URL("../server/community-reaction-message.mjs", import.meta.url), "utf8"), ts.ScriptTarget.Latest, true);
const fn = name => source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
function queries(node) {
  const values = [];
  function visit(item) {
    if (ts.isCallExpression(item) && item.expression.getText().endsWith(".query")) {
      const sql = item.arguments[0];
      if (sql && (ts.isStringLiteral(sql) || ts.isNoSubstitutionTemplateLiteral(sql))) values.push(sql.text);
    }
    ts.forEachChild(item, visit);
  }
  visit(node); return values;
}
const handoff = queries(fn("processCommunityReactionJobs")).find(sql => sql.includes("SET status = 'web_pending'"));
const workerQueries = queries(fn("processCommunityReactionJobsUnlocked"));
const claim = workerQueries.find(sql => sql.includes("SET status = 'web_processing'"));
const select = workerQueries.find(sql => sql.includes("SELECT order_id, request_id"));
const runtime = new URL("../output/category-transfer-test/node_modules/@electric-sql/pglite/dist/index.js", import.meta.url);

test("new requests are web-owned immediately and the web queue uses a different lock from old Onliner builds", () => {
  const insertions = [...queries(source), ...queries(handler)].filter(sql => sql.includes("INSERT INTO community_reaction_jobs"));
  assert.ok(insertions.length >= 5);
  for (const sql of insertions) assert.match(sql, /emoji, status\)[\s\S]*'web_pending'/);
  const declaration = source.statements.find(node => ts.isVariableStatement(node) && node.declarationList.declarations[0].name.getText(source) === "communityReactionJobsLockKey");
  assert.notEqual(Number(declaration.declarationList.declarations[0].initializer.text), 1_746_203_914);
});

test("web handoff and claims coexist with an unchanged legacy Onliner without duplicate ownership", { skip: !fs.existsSync(runtime) }, async () => {
  const { PGlite } = await import(runtime.href);
  const db = new PGlite();
  try {
    await db.exec(`CREATE TABLE community_reaction_jobs (
      order_id TEXT, request_id TEXT DEFAULT 'r', discord_user_id TEXT DEFAULT 'member', account_id TEXT,
      channel_id TEXT, message_id TEXT, emoji TEXT DEFAULT 'x', attempts INTEGER DEFAULT 0, status TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW(), next_attempt_at TIMESTAMPTZ DEFAULT NOW(), completed_at TIMESTAMPTZ, last_error TEXT
    );
    INSERT INTO community_reaction_jobs(order_id,status,attempts,next_attempt_at) VALUES
      ('waiting','pending',3,NOW()-INTERVAL '1 minute'),
      ('legacy-live','processing',1,NOW()+INTERVAL '1 minute'),
      ('legacy-expired','processing',2,NOW()-INTERVAL '10 minutes');`);
    const before = (await db.query("SELECT * FROM community_reaction_jobs WHERE order_id='waiting'")).rows[0];
    await db.query(handoff);
    const after = (await db.query("SELECT * FROM community_reaction_jobs WHERE order_id='waiting'")).rows[0];
    assert.equal(after.status, "web_pending"); assert.equal(after.attempts, 3);
    assert.equal(new Date(after.next_attempt_at).getTime(), new Date(before.next_attempt_at).getTime());
    assert.deepEqual((await db.query(select)).rows.map(row => row.order_id), ["waiting"]);
    const legacyClaim = `UPDATE community_reaction_jobs SET status='processing', next_attempt_at=NOW()+INTERVAL '5 minutes'
      WHERE order_id=$1 AND request_id=$2 AND discord_user_id=$3 AND emoji=$4
        AND (status='pending' OR (status='processing' AND next_attempt_at<=NOW())) RETURNING order_id`;
    const args = ["waiting", "r", "member", "x"];
    assert.equal((await db.query(legacyClaim, args)).rows.length, 0, "an old worker's pre-read job cannot claim after handoff");
    assert.equal((await db.query(claim, args)).rows.length, 1);
    assert.equal((await db.query(claim, args)).rows.length, 0, "another web replica cannot claim the same live lease");
    assert.equal((await db.query(legacyClaim, args)).rows.length, 0, "the old worker cannot steal web processing work");
    const legacyRows = (await db.query("SELECT status FROM community_reaction_jobs WHERE order_id LIKE 'legacy-%'")).rows;
    assert.ok(legacyRows.every(row => row.status === "processing"), "never take a job already started by the old Onliner, including an expired lease");

    await db.exec("INSERT INTO community_reaction_jobs(order_id,status) VALUES ('claimed-first','pending')");
    assert.equal((await db.query(legacyClaim, ["claimed-first", "r", "member", "x"])).rows.length, 1);
    await db.query(handoff);
    assert.equal((await db.query(select)).rows.length, 0, "legacy work that claimed first stays with its original worker");
  } finally { await db.close(); }
});

test("request cancellation covers both legacy pending and web pending without cancelling in-flight jobs", { skip: !fs.existsSync(runtime) }, async () => {
  const { PGlite } = await import(runtime.href);
  const db = new PGlite();
  try {
    await db.exec(`CREATE TABLE community_reaction_jobs(order_id TEXT,request_id TEXT,discord_user_id TEXT,emoji TEXT,status TEXT,completed_at TIMESTAMPTZ,last_error TEXT);
      INSERT INTO community_reaction_jobs VALUES
        ('order','r','old','x','pending',NULL,NULL),('order','r','web','x','web_pending',NULL,NULL),
        ('order','r','active','x','web_processing',NULL,NULL);`);
    const sql = queries(fn("cancelPendingCommunityReactions")).find(value => value.includes("RETURNING request_id, discord_user_id, emoji"));
    assert.deepEqual((await db.query(sql, ["order", null])).rows.map(row => row.discord_user_id).sort(), ["old", "web"]);
    assert.equal((await db.query("SELECT status FROM community_reaction_jobs WHERE discord_user_id='active'")).rows[0].status, "web_processing");
  } finally { await db.close(); }
});
