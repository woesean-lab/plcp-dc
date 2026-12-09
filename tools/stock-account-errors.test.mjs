import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = fs.readFileSync(new URL("../src/pages/HomePage.tsx", import.meta.url), "utf8");
const ast = ts.createSourceFile("HomePage.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const formatter = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === "describeCommunityAccountError");
const compiled = ts.transpileModule(formatter.getText(ast), { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText;
const describe = vm.runInNewContext(compiled + ";describeCommunityAccountError;");

test("the account error presentation retains failure stage, codes and retry information", () => {
  for (const [title, message] of [
    ["Discord rate limit", "Discord OAuth authorization failed: Discord is rate limiting OAuth authorizations. (HTTP 429 · Retry after 8s)"],
    ["Token was rejected", "Account identity check failed: Discord rejected this account token. (HTTP 401)"],
    ["Token was rejected", "Gateway connection failed: Discord closed the Gateway before READY (Gateway 4004). The account token was rejected."],
    ["Account verification required", "Discord OAuth authorization failed: Discord requires you to verify your account. (HTTP 403 · Code 50009)"],
    ["Authorization failed", "Account identity check failed: Discord refused this request; the token was not confirmed invalid. (HTTP 403)"],
    ["Authorization failed", "OAuth code exchange failed: Discord rejected the bot's OAuth credentials. (HTTP 401 · Code invalid_client)"],
    ["Authorization failed", "Gateway connection failed: The account's proxy request timed out. (Code ETIMEDOUT)"],
    ["No proxy available", "Add an available proxy to the Onliner proxy pool before authorizing accounts."]
  ]) {
    const result = describe(message);
    assert.equal(result.title, title);
    assert.equal(result.detail, message);
  }
});
