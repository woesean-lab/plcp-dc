import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { credentialCodec } from "../tools/set-rotating-order-duration.mjs";

const ast = ts.createSourceFile("index.mjs", fs.readFileSync(new URL("./index.mjs", import.meta.url), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const fn = name => ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(ast);
const codec = credentialCodec("prefix-cleanup-test-secret");
const pgRuntime = new URL("../output/category-transfer-test/node_modules/@electric-sql/pglite/dist/index.js", import.meta.url);

test("opening an existing order permanently removes only recovered prefixes from encrypted assignments", { skip: !fs.existsSync(pgRuntime) }, async () => {
  const { PGlite } = await import(pgRuntime.href);
  const db = new PGlite();
  try {
    await db.exec("CREATE TABLE app_settings (setting_key text PRIMARY KEY, encrypted_value text, updated_at timestamptz DEFAULT NOW())");
    const scope = { pool: db, getDcordOrderTokensSettingKey: id => `dcord_order_tokens_${id}`, decryptCredential: codec.decrypt, encryptCredential: codec.encrypt };
    vm.runInNewContext(fn("loadDcordOrderTokens"), scope);
    const original = ["recovered|mail@example.test:password:token:TWOFACTOR", "plain-token", "recovered|plain-token", "", "RECOVERED| recovered|second-token", "mail:password-with-recovered|inside:token"];
    const expected = ["mail@example.test:password:token:TWOFACTOR", "plain-token", "plain-token", "", "second-token", "mail:password-with-recovered|inside:token"];
    const encrypted = codec.encrypt(JSON.stringify(original));
    await db.query("INSERT INTO app_settings (setting_key,encrypted_value) VALUES ('dcord_order_tokens_order',$1)", [encrypted]);
    assert.deepEqual(Array.from(await scope.loadDcordOrderTokens("order")), expected);
    const saved = (await db.query("SELECT encrypted_value FROM app_settings")).rows[0].encrypted_value;
    assert.notEqual(saved, encrypted);
    assert.deepEqual(JSON.parse(codec.decrypt(saved)), expected);
    await scope.loadDcordOrderTokens("order");
    assert.equal((await db.query("SELECT encrypted_value FROM app_settings")).rows[0].encrypted_value, saved, "clean reads do not rewrite encrypted data");
    assert.equal(original[0], "recovered|mail@example.test:password:token:TWOFACTOR");

    // A replacement saved while cleanup was preparing must win.
    await db.query("UPDATE app_settings SET encrypted_value=$1", [encrypted]);
    let raced = false;
    scope.pool = { query: async (sql, args) => {
      if (sql.startsWith("UPDATE") && !raced) {
        raced = true;
        await db.query("UPDATE app_settings SET encrypted_value=$1", [codec.encrypt(JSON.stringify(["replacement-account"]))]);
      }
      return db.query(sql, args);
    } };
    assert.deepEqual(Array.from(await scope.loadDcordOrderTokens("order")), ["replacement-account"]);
    assert.deepEqual(JSON.parse(codec.decrypt((await db.query("SELECT encrypted_value FROM app_settings")).rows[0].encrypted_value)), ["replacement-account"]);
  } finally { await db.close(); }
});

test("new order and stock writes strip recovered labels while preserving credential fields and order slots", async () => {
  let saved;
  const scope = { getDcordOrderTokensSettingKey: value => value, saveEncryptedSetting: async (_key, value) => { saved = JSON.parse(value); } };
  vm.runInNewContext(["saveDcordOrderTokens", "normalizeBoostTokenList", "normalizeBoostTokenStock", "removeBoostTokenTwoFactor"].map(fn).join("\n"), scope);
  await scope.saveDcordOrderTokens("order", ["recovered|mail:password:token:TWOFACTOR", "recovered|plain-token", "plain-token", ""]);
  assert.deepEqual(saved, ["mail:password:token:TWOFACTOR", "plain-token", "plain-token", ""]);
  const stock = scope.normalizeBoostTokenStock({ oneMonthTokens: "recovered|mail:password:token:TWOFACTOR\nRECOVERED|plain-token\nplain-token" });
  assert.deepEqual(Array.from(stock.oneMonth), ["mail:password:token:TWOFACTOR", "plain-token"]);
});
