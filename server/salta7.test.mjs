import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { resolveSubmittedBoostToken } from "../shared/boost-stock-token.mjs";
import { createSalta7Client, extractBoostStockToken, maskBoostStockToken } from "./salta7.mjs";

const sampleDiscordToken = `${"A".repeat(24)}.${"B".repeat(6)}.${"C".repeat(32)}`;
const stockFormats = [
  "sample-token",
  `person@example.test:private-password:${sampleDiscordToken}`,
  `person@example.test:private-password:${sampleDiscordToken}:private-2fa`,
  `recovered| person@example.test;password:with:colons:${sampleDiscordToken}:private-2fa`
];
const unsafeStockFormats = [
  "person@example.test:private-password:not-a-token:private-2fa",
  `person@example.test:private-password:not-a-token:${sampleDiscordToken}`,
  `person@example.test:private-password:${sampleDiscordToken}:mfa.${"Z".repeat(30)}`
];

test("admin reveal reuses the submitted token and rejects mismatched or already redacted assignments", () => {
  for (const line of stockFormats.slice(1)) {
    assert.equal(resolveSubmittedBoostToken(line, "…CCCC"), sampleDiscordToken);
  }
  assert.equal(resolveSubmittedBoostToken(stockFormats[0], "…oken"), stockFormats[0]);
  assert.equal(resolveSubmittedBoostToken(stockFormats[2], "…AB12"), "");
  assert.equal(resolveSubmittedBoostToken("AAAA...CCCCCC", "…CCCC"), "");
  assert.equal(resolveSubmittedBoostToken(stockFormats[2], ""), "");
});

function fixture(options = {}) {
  let time = 0; const calls = [];
  const client = createSalta7Client({ loadKey: async () => "secret-api-key", now: () => time, sleep: async ms => { time += ms; }, pollMs: 1, maxWaitMs: 3,
    fetch: async (url, init) => {
      const path = url.pathname; calls.push({ url: String(url), ...init });
      if (options.fetch) return options.fetch(url, init, calls);
      if (path === "/balance") return Response.json({ balance: 12.4, token: "must-not-escape" });
      if (path === "/task/create") return Response.json({ job_id: "job-1", status: "running" });
      if (path === "/task/status") return Response.json({ job_id: "job-1", status: options.pending ? "running" : "completed", total: 1 });
      if (path === "/task/items") return Response.json({ job_id: "job-1", items: [{ line: "sample-token", status: "joined", boosts: options.boosts ?? 2, note: "private credential" }] });
      assert.fail(path);
    }
  });
  return { client, calls };
}

test("BYOT boost payload contains only tool, invite and our token; proxy is never transmitted", async () => {
  const api = fixture();const saved=[];
  const result = await api.client.run("sample-token", "invite", { proxy: "secret-proxy", onTaskCreated: async id => saved.push(id) });
  assert.deepEqual(JSON.parse(api.calls[0].body), { tool: "boost", invite: "invite", tokens: ["sample-token"] });
  assert.equal(api.calls[0].headers.Authorization,"Bearer secret-api-key");
  assert.ok(api.calls.every(call => !JSON.stringify(call).includes("secret-proxy")));
  assert.deepEqual(saved,["job-1"]);assert.equal(result.boostCount,2);assert.equal(result.boosted,true);
  assert.equal(result.dcordTaskId,"job-1");
  assert.ok(!JSON.stringify(result).includes("private credential"));
});

test("cancel before submission sends nothing; cancel after acceptance preserves the saved job without further polling", async () => {
  const before = fixture();
  assert.equal((await before.client.run("sample-token", "invite", { shouldCancel: async () => true })).status, "queued");
  assert.equal(before.calls.length, 0);
  const after = fixture(); let cancelled = false;
  const result = await after.client.run("sample-token", "invite", {
    shouldCancel: async () => cancelled,
    onTaskCreated: async () => { cancelled = true; }
  });
  assert.equal(after.calls.length, 1);
  assert.equal(result.dcordTaskId, "job-1");
  assert.equal(result.taskPending, true);
  assert.equal(result.transportUncertain, true);
});

test("re-join uses join tool and never applies boosts", async () => {
  const api=fixture();const result=await api.client.run("sample-token","invite",{boost:false});
  assert.equal(JSON.parse(api.calls[0].body).tool,"join");assert.equal(result.boostCount,0);assert.equal(result.success,true);
});

test("one applied boost is counted as one, with no assumed full delivery", async () => {
  const result=await fixture({boosts:1}).client.run("sample-token","invite");
  assert.equal(result.boostCount,1);assert.equal(result.boosted,false);assert.equal(result.status,"partial");
});

test("saved jobs resume without resubmitting tokens, including status polling failures", async () => {
  let statusCalls=0;
  const api=fixture({fetch:async url=>{
    if(url.pathname==="/task/status") {if(++statusCalls===1)throw Error("Network down");return Response.json({job_id:"job-1",status:"completed",total:1});}
    if(url.pathname==="/task/items")return Response.json({job_id:"job-1",items:[{line:"sample-token",status:"already_in",boosts:2}]});
    assert.fail("must not create");
  }});
  const result=await api.client.run("sample-token","invite",{existingTaskId:"job-1"});
  assert.equal(result.boostCount,2);assert.ok(api.calls.every(call=>call.method==="GET"));
});

test("running jobs retain saved IDs after deadline instead of duplicating work",async()=>{
  const api=fixture({pending:true});const result=await api.client.run("sample-token","invite");
  assert.equal(result.taskPending,true);assert.equal(result.dcordTaskId,"job-1");assert.equal(api.calls.filter(call=>call.method==="POST").length,1);
});

test("uncertain submission never retries a POST or leaks upstream credentials",async()=>{
  for (const mode of ["network","missing-id","invalid-json","upstream"]) {
    const api=fixture({fetch:async()=>{
      if(mode==="network")throw Error("secret-api-key sample-token");
      if(mode==="missing-id")return Response.json({status:"running"});
      if(mode==="invalid-json")return new Response("<html>secret</html>");
      return Response.json({detail:"secret-api-key sample-token"},{status:502});
    }});
    const result=await api.client.run("sample-token","invite");
    assert.equal(result.transportUncertain,true,mode);assert.equal(api.calls.length,1);
    assert.ok(!JSON.stringify(result).includes("secret-api-key"));assert.ok(!JSON.stringify(result).includes("sample-token"));
  }
});

test("known API failures keep actionable safe messages and distinguish rejected from uncertain jobs",async()=>{
  for(const status of [400,401,403,409,429,503]) {
    const api=fixture({fetch:async()=>Response.json({detail:"sample-token"},{status})});
    const result=await api.client.run("sample-token","invite");
    assert.equal(result.transportUncertain,false);assert.equal(result.providerBlocked,[401,403,429,503].includes(status));
    assert.equal(result.httpStatus,status);assert.ok(!JSON.stringify(result).includes("sample-token"));
    assert.match(result.boostMessage,new RegExp(`HTTP ${status}`));
  }
});

test("task rejection preserves the provider reason while redacting account lines, passwords and API keys",async()=>{
  const line=`person@example.com:private-password:${sampleDiscordToken}`;
  const api=fixture({fetch:async()=>Response.json({detail:`No valid accounts to run. Rejected ${line}; key secret-api-key; password private-password; token ${sampleDiscordToken}`},{status:400})});
  const result=await api.client.run(line,"invite");
  assert.match(result.boostMessage,/No valid accounts to run/);assert.match(result.boostMessage,/HTTP 400/);
  for(const secret of [line,"person@example.com","private-password",sampleDiscordToken,"secret-api-key"])assert.ok(!result.boostMessage.includes(secret));
  assert.equal(api.calls.length,1);
});

test("validation errors show field/message without leaking input or ctx",async()=>{
  const api=fixture({fetch:async()=>Response.json({detail:[{loc:["body","tokens",0],msg:"Invalid account format",input:"not-public",ctx:{password:"hidden-context"}}]},{status:422})});
  const result=await api.client.run("sample-token","invite");
  assert.match(result.boostMessage,/body.tokens.0: Invalid account format/);
  for(const secret of ["not-public","hidden-context"])assert.ok(!JSON.stringify(result).includes(secret));
});

test("wrong job IDs and missing results cannot establish successful delivery",async()=>{
  for(const mode of ["wrong-id","missing-item","pending-item"]) {
    const api=fixture({fetch:async url=>url.pathname==="/task/status"?Response.json({job_id:mode==="wrong-id"?"other":"job-1",status:"completed",total:1}):Response.json({job_id:"job-1",items:mode==="missing-item"?[]:[{line:"sample-token",status:"pending"}]})});
    const result=await api.client.run("sample-token","invite",{existingTaskId:"job-1"});assert.equal(result.taskPending,true);assert.equal(result.success,false);
  }
});

test("connection check exposes balance only, never the API token returned by /balance",async()=>{
  const api=fixture();assert.deepEqual(await api.client.check(),{connected:true,status:"ok",message:"Salta7 API is reachable.",balance:12.4});
  assert.equal(api.calls.length,1);assert.equal(api.calls[0].method,"GET");
});

const source=fs.readFileSync(new URL("./index.mjs",import.meta.url),"utf8");
const ast=ts.createSourceFile("index.mjs",source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
const code=name=>ast.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text===name).getText(ast);
test("production provider dispatcher sends Salta7 orders to Salta7 and preserves Dcord as default",async()=>{
  const sent=[];
  let dcordCalls=0;
  const context={salta7Client:{run:async(...args)=>{sent.push(args);return {boostCount:2}}},removeBoostTokenTwoFactor:value=>value,redactToken:()=>"masked",requestDcord:async()=>{dcordCalls+=1;throw Object.assign(Error("Dcord route"),{providerBlocked:true})},dcordTaskCreatePath:"/api/task/create",extractBoostStockToken,isDcordUpstreamVerificationMessage:()=>false};
  vm.runInNewContext(code("runDcordBoostToken")+";this.run=runDcordBoostToken;",context);
  assert.equal((await context.run("sample-token","invite",{boostProvider:"salta7"})).boostCount,2);assert.equal(sent.length,1);
  await context.run("sample-token","invite",{});assert.equal(sent.length,1);assert.equal(dcordCalls,1);
});


test("token checker sends only the check tool and our token, and whitelists returned facts", async () => {
  const stockLine = stockFormats[2];
  const api = fixture({ fetch: async url => url.pathname === "/task/create" ? Response.json({ job_id: "check" }) : Response.json({ job_id: "check", status: "completed", items: [{ line: sampleDiscordToken, status: "valid", nitro: true, nitro_days: 41, boost_free: 0, premium_type: 2, email: "private", required_action: "private", unknown: "secret" }] }) });
  assert.equal(await api.client.createTokenCheck(stockLine), "check");
  assert.deepEqual(JSON.parse(api.calls[0].body), { tool: "check", tokens: [sampleDiscordToken] });
  const result = await api.client.getTokenCheck("check", stockLine);
  assert.equal(result.status, "valid"); assert.equal(result.boostFree, 0); assert.equal(result.nitroDays, 41);
  assert.ok(!JSON.stringify(result).includes("private")); assert.ok(!JSON.stringify(result).includes("password"));
});

test("checker handles queued, missing, malformed and foreign-job results without assuming validity", async () => {
  for (const [payload, expected] of [
    [{ job_id: "check", status: "running", items: [] }, "running"],
    [{ job_id: "check", status: "completed", items: [{ line: "other", status: "valid" }] }, "error"],
    [{ job_id: "check", status: "completed", items: [{ line: "token", status: "locked", lock_type: "phone", nitro_days: -1, boost_free: 20 }] }, "locked"]
  ]) {
    const api = fixture({ fetch: async () => Response.json(payload) }); const result = await api.client.getTokenCheck("check", "token");
    assert.equal(result.status, expected); if (expected === "locked") { assert.equal(result.lockType, "phone"); assert.equal(result.boostFree, null); assert.equal(result.nitroDays, null); }
  }
  await assert.rejects(fixture({ fetch: async () => Response.json({ job_id: "other", items: [] }) }).client.getTokenCheck("check", "token"));
  await assert.rejects(fixture({ fetch: async () => Response.json({}) }).client.createTokenCheck("token"), { uncertain: true });
});


test("bulk checker submits one credential-free job and maps reordered results to their own accounts", async () => {
  const stockLines = [stockFormats[3], "two", "three"];
  const api = fixture({ fetch: async url => url.pathname === "/task/create" ? Response.json({ job_id: "bulk" }) : Response.json({ job_id: "bulk", status: "running", items: [{ line: "two", status: "locked", lock_type: "phone" }, { line: sampleDiscordToken, status: "valid", boost_free: 1 }] }) });
  assert.equal(await api.client.createTokenChecks(stockLines), "bulk");
  assert.deepEqual(JSON.parse(api.calls[0].body), { tool: "check", tokens: [sampleDiscordToken, "two", "three"] });
  const results = await api.client.getTokenChecks("bulk", stockLines);
  assert.deepEqual(results.map(result => result.status), ["valid", "locked", "running"]);
  assert.equal(results[0].boostFree, 1); assert.equal(results[1].lockType, "phone");
  assert.equal(api.calls.length, 2); assert.ok(!JSON.stringify(api.calls).includes("password"));
});

test("check submissions reject malformed stock lines locally and accepted legacy checks can still be read", async () => {
  const api = fixture({ fetch: async () => Response.json({ job_id: "saved-check", status: "completed", items: [{ line: "legacy-token", status: "valid" }] }) });
  for (const line of unsafeStockFormats) {
    await assert.rejects(api.client.createTokenCheck(line), { statusCode: 400 });
    await assert.rejects(api.client.createTokenChecks([sampleDiscordToken, line]), { statusCode: 400 });
  }
  assert.equal(api.calls.length, 0);
  assert.equal((await api.client.getTokenCheck("saved-check", "mail:password:legacy-token:2fa")).status, "valid");
  assert.equal(api.calls[0].method, "GET");
});

test("Salta7 Boost sends only the token from stock regardless of the saved 2FA flag", async () => {
  const api = fixture();
  const context = { salta7Client: api.client, redactToken: () => "masked" };
  vm.runInNewContext(code("removeBoostTokenTwoFactor") + "\n" + code("runDcordBoostToken") + ";this.run=runDcordBoostToken;", context);
  for (const line of stockFormats) {
    for (const removeTwoFactor of [true, false]) {
      let submittedTokenPreview;
      await context.run(line, "invite", { boostProvider: "salta7", removeTwoFactor,
        onTaskCreated: (_id, timing) => { submittedTokenPreview = timing.submittedTokenPreview; } });
      const posted = api.calls.filter(call => call.method === "POST").at(-1);
      assert.deepEqual(JSON.parse(posted.body), { tool: "boost", invite: "invite", tokens: [line === "sample-token" ? line : sampleDiscordToken] });
      assert.equal(submittedTokenPreview, line === "sample-token" ? "…oken" : "…CCCC");
    }
  }
});

function dcordBoostFixture() {
  const requests = [];
  const context = { requestDcord: async (_path, init) => { requests.push(init); return {}; }, dcordTaskCreatePath: "/create", dcordTaskStatusPath: "/status", dcordTaskMaxWaitMs: 1000,
    extractBoostStockToken, maskBoostStockToken, redactToken: () => "masked",
    getDcordTaskId: () => "job", getDcordTaskStatus: () => "completed", normalizeDcordTaskResult: () => ({ boosted: true }) };
  vm.runInNewContext(["removeBoostTokenTwoFactor", "extractDcordApiToken", "runDcordBoostToken"].map(code).join("\n") + ";this.run=runDcordBoostToken;", context);
  return { requests, run: context.run };
}

test("Dcord Boost sends only the stock token and keeps the invite, boost flag and assigned proxy", async () => {
  const { run, requests } = dcordBoostFixture();
  for (const line of stockFormats) {
    for (const removeTwoFactor of [true, false]) {
      let submittedTokenPreview;
      await run(line, "invite", { removeTwoFactor, proxy: "assigned-proxy",
        onTaskCreated: (_id, timing) => { submittedTokenPreview = timing.submittedTokenPreview; } });
      const posted = requests.filter(request => request.method === "POST").at(-1);
      assert.deepEqual(JSON.parse(posted.body), { type: "join", token: line === "sample-token" ? line : sampleDiscordToken, invite: "invite", boost: true, proxy: "assigned-proxy" });
      assert.equal(submittedTokenPreview, line === "sample-token" ? "…oken" : "…CCCC");
    }
  }
});

test("both providers reject ambiguous stock entries locally and still poll previously accepted jobs", async () => {
  const salta = fixture();
  const dcord = dcordBoostFixture();
  for (const line of unsafeStockFormats) {
    assert.match((await salta.client.run(line, "invite")).boostMessage, /single Discord token/);
    assert.match((await dcord.run(line, "invite")).boostMessage, /single Discord token/);
  }
  assert.equal(salta.calls.length, 0);
  assert.equal(dcord.requests.length, 0);

  assert.equal((await salta.client.run(unsafeStockFormats[0], "invite", { existingTaskId: "job-1" })).boosted, true);
  assert.equal((await dcord.run(unsafeStockFormats[0], "invite", { existingTaskId: "job-1" })).boosted, true);
  assert.ok(salta.calls.every(call => call.method === "GET"));
  assert.ok(dcord.requests.every(call => call.method === "GET"));
});

test("Dcord Join-only keeps the existing request format", async () => {
  const { run, requests } = dcordBoostFixture();
  await run("email:password:join-token:2fa", "invite", { boost: false, removeTwoFactor: true });
  assert.deepEqual(JSON.parse(requests[0].body), { type: "join", token: "join-token", invite: "invite", boost: false });
});
