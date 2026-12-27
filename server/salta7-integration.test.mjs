import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { BOOST_CONCURRENCY_DEFAULT, BOOST_CONCURRENCY_MAX } from "./boost-concurrency-settings.mjs";
import * as rotatingDuration from "../shared/rotating-duration.mjs";
import { createSalta7Client } from "./salta7.mjs";
import { cancelledBoostDelivery } from "./boost-delivery-cancel.mjs";
import { getBoostProviderName } from "../shared/boost-providers.mjs";
import { runBoostsPanelBoost } from "./boostspanel.mjs";

const source=fs.readFileSync(new URL("./index.mjs",import.meta.url),"utf8");
const ast=ts.createSourceFile("index.mjs",source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
const fn=name=>ast.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text===name).getText(ast);
const route=path=>ast.statements.find(node=>ts.isExpressionStatement(node)&&ts.isCallExpression(node.expression)&&node.expression.expression.getText(ast)==="app.post"&&node.expression.arguments[0]?.text===path).getText(ast);
const response=()=>({statusCode:200,status(code){this.statusCode=code;return this},json(body){this.body=body;return this},set(){return this}});

function createRoute(stockOverride, rotatingTokens = ["rotating-token"], boosts = 4, humanizer = null) {
  const saved=[],proxyReservations=[],processing=[],assigned=[],rotatingReservations=[],humanized=[];let handler;let remaining;
  const stock=stockOverride??{oneMonth:["token1","token2","token3"],threeMonth:["3m-token"]};
  const scope={...rotatingDuration,app:{post:(_path,_auth,fn)=>{handler=fn}},requireSession(){},loadSalta7ApiKey:async()=>"key",extractDiscordInviteCode:value=>value,normalizeDcordBoostConcurrency:()=>1,
    requireDiscordOrderAgeAcknowledgement: async () => true,
    readBoostConcurrencySettings: async () => ({ boosts }),
    BOOST_CONCURRENCY_MAX,
    inviteVerificationBotSettings: { resolve: async () => ({}) },normalizeSubmittedDiscordResolution:()=>({guildId:"guild",guildName:"Sample server"}),normalizeDiscordGuildName:value=>value,
    checkDcordBoostMembershipScreening:async()=>({status:"closed"}),loadBoostTokenStock:async()=>stock,saveBoostTokenStock:async value=>{remaining=value;return value},
    createDcordOrderId:()=>"boost-test",reserveDcordProxies:async count=>{proxyReservations.push(count);return ["proxy1","proxy2"]},
    saveDcordOrderTokens:async(_id,tokens)=>assigned.push(Array.from(tokens)),saveDcordOrderProxies:async()=>{},saveTrackedOrderPayload:async order=>saved.push(structuredClone(order)),
    processDcordBoostOrder:async (...args)=>processing.push(args),summarizeBoostTokenStock:value=>value,redactToken:value=>value,console,
    rotatingBoostStock:{reserveForDelivery:async(...args)=>{rotatingReservations.push(args);return {tokens:rotatingTokens,proxies:[]}}},
    crypto: { randomUUID: () => "humanizer-job" },
    pool: { query: async () => ({ rows: humanizer ? [{ id: "package", name: "Saved package", payload: {} }] : [] }) },
    salta7Humanizer: { recipe: () => { if (humanizer?.invalid) throw Object.assign(new Error("Unsupported package"), { statusCode: 400 }); } },
    runDcordOrderHumanizer: async (...args) => { humanized.push(args); return { id: "humanizer-job", status: humanizer?.pending ? "running" : "completed", total: 2, succeeded: 2, failed: 0, results: [] }; }
  };
  vm.runInNewContext(fn("createQueuedDcordResult")+"\n"+fn("createBoostOrder")+"\n"+route("/api/dcord/boost-orders"),scope);
  return {run:async(body)=>{const res=response();await handler({body:{id:"invite",amount:4,duration:1,...body}},res,error=>{throw error});return res},saved,processing,proxyReservations,assigned,rotatingReservations,humanized,get remaining(){return remaining}};
}

test("creation-time Humanizer uses the saved provider and waits for Salta7 before boosting", async () => {
  for (const boostProvider of ["salta7", "dcord"]) {
    const api = createRoute(undefined, undefined, 4, {});
    assert.equal((await api.run({ boostProvider, humanizerPackageId: "package" })).statusCode, 200);
    await new Promise(setImmediate);
    assert.equal(api.humanized.length, 1);
    assert.equal(api.humanized[0][6], boostProvider);
    assert.equal(api.humanized[0][4], "humanizer-job");
    assert.equal(api.humanized[0][2].length, boostProvider === "salta7" ? 0 : 2);
    assert.equal(api.processing.length, 1);
  }
  const pending = createRoute(undefined, undefined, 4, { pending: true });
  await pending.run({ boostProvider: "salta7", humanizerPackageId: "package" });
  await new Promise(setImmediate);
  assert.equal(pending.processing.length, 0);
  assert.equal(pending.saved.at(-1).status, "HUMANIZING");
  assert.equal(pending.saved.at(-1).humanizerStatus, "running");
  const invalid = createRoute(undefined, undefined, 4, { invalid: true });
  await assert.rejects(invalid.run({ boostProvider: "salta7", humanizerPackageId: "package" }), /Unsupported package/);
  assert.equal(invalid.assigned.length, 0);
  assert.equal(invalid.saved.length, 0);
});

test("Salta7 creation reserves our tokens without consuming delivery proxies; Dcord keeps them",async()=>{
  for(const boostProvider of ["salta7","dcord",undefined]){
    const api=createRoute();const res=await api.run({boostProvider});
    assert.equal(res.statusCode,200);assert.equal(api.saved[0].boostProvider,boostProvider??"salta7");
    assert.equal(api.saved[0].useProxy,boostProvider==="dcord");
    assert.equal(api.proxyReservations.length,boostProvider==="dcord"?1:0);
    assert.deepEqual(Array.from(api.processing[0][1]),["token1","token2"]);
    assert.deepEqual(Array.from(api.remaining.oneMonth),["token3"]);
  }
});

test("invalid provider cannot reserve or submit stock",async()=>{
  const api=createRoute();assert.equal((await api.run({boostProvider:"other"})).statusCode,400);
  assert.equal(api.saved.length,0);assert.equal(api.processing.length,0);assert.equal(api.proxyReservations.length,0);
});

test("new Boost orders use the Settings concurrency limit for every supported provider and stock pool", async () => {
  const tokens = Array.from({ length: 30 }, (_, index) => `token-${index}`);
  for (const boostProvider of ["salta7", "dcord"]) for (const boostStockPool of ["regular", "rotating"]) {
    if (boostStockPool === "rotating" && boostProvider === "dcord") continue;
    for (const boosts of [1, 2, 4, 5, 15]) for (const concurrency of [undefined, 0, 1, 99]) {
      const api = createRoute({ oneMonth: tokens, threeMonth: [] }, tokens, boosts);
      const res = await api.run({ boostProvider, boostStockPool, amount: 60, concurrency });
      assert.equal(res.statusCode, 200);
      assert.equal(api.saved[0].concurrency, boosts);
      assert.equal(api.processing[0][0].concurrency, boosts);
      assert.equal(res.body.concurrency, boosts);
    }
  }
});

test("small Boost orders retain their amount-based concurrency cap", async () => {
  for (const [amount, expected] of [[2, 1], [4, 1], [6, 2]]) {
    const api = createRoute(undefined, undefined, 15);
    await api.run({ amount, concurrency: 15 });
    assert.equal(api.saved[0].concurrency, expected);
  }
});

test("boost creation uses Settings-managed replacement and keeps default request formatting without form flags", async () => {
  for (const boostProvider of ["salta7", "dcord"]) {
    for (const autoReplace of [undefined, false]) {
      const api = createRoute();
      await api.run({ boostProvider, autoReplace });
      assert.equal(api.saved[0].autoReplace, true);
      assert.equal(api.saved[0].removeTwoFactor, true);
    }
  }
});

test("boost status exposes current Settings enablement without overwriting the saved order", async () => {
  let boosts = 0;
  const scope = { loadDcordOrderTokens: async () => [], readAutoReplaceSettings: async () => ({ members: 3, boosts }) };
  vm.runInNewContext(fn("revealDcordOrderTokens") + ";this.reveal=revealDcordOrderTokens;", scope);
  for (const autoReplace of [undefined, false, true]) {
    const order = { uniqid: "boost-test", provider: "dcord", autoReplace, dcordResults: [] };
    for (const limit of [0, 3, 0]) {
      boosts = limit;
      assert.equal((await scope.reveal(order)).autoReplace, limit > 0);
      assert.equal(order.autoReplace, autoReplace);
    }
  }
});

function worker(result, overrides = {}) {
  const saved=[],submissions=[],scheduled=[],returned=[];
  const scope={...rotatingDuration,getBoostProviderName,cancelledBoostDelivery,dcordOrderCancelledJobs:new Set(),isDcordDeliveryCancelled:async id=>scope.dcordOrderCancelledJobs.has(id),dcordOrderProcessingJobs:new Set(),dcordOrderPausedJobs:new Set(),dcordRetryBaseMs:1,dcordTaskPollIntervalMs:5,dcordMaxRetryAttempts:12,
    saveTrackedOrderPayload:async value=>saved.push(structuredClone(value)),loadDcordOrderProxies:async()=>assert.fail("Salta7 must not load delivery proxies"),
    rotatingBoostStock:{canSubmit:async()=>false},
    runDcordBoostToken:async(token,invite,options)=>{submissions.push({token,invite,options});if(!options.existingTaskId)await options.onTaskCreated("saved-job",{});return typeof result === "function" ? result() : result},
    recordUsedBoostToken:async()=>({id:"usage"}),updateUsedBoostTokenResult:async()=>{},mutateUsedBoostTokenHistory:async()=>{},getDcordRetryDelay:()=>1,returnDcordTokensToStock:async(_order,tokens,results)=>{const queued=tokens.filter((_token,index)=>scope.canReturnDcordTokenResult(results[index]));returned.push(...queued);return queued.length;},returnDcordTokenToStock:async(_order,token)=>{returned.push(token);return true},
    scheduleDcordOrderRetry:(...args)=>scheduled.push(args),markDcordProviderFailure:()=>assert.fail("Salta7 must not mutate Dcord circuit"),markDcordProviderHealthy:()=>assert.fail("Salta7 must not mutate Dcord circuit"),
    checkDcordProviderAvailability:()=>assert.fail("Salta7 must not use Dcord availability"),redactToken:()=>"masked",defaultDcordBoostConcurrency:BOOST_CONCURRENCY_DEFAULT,BOOST_CONCURRENCY_MAX,isDcordUpstreamVerificationMessage:()=>false,
    ...overrides
  };
  const names=["normalizeDcordBoostConcurrency","getDcordResultBoostCount","isDcordTaskPendingResult","isDcordUnconfirmedRunningResult","isRunnableDcordResult","isDcordCloudflareBlockedResult","isUncertainDcordTransportResult","createQueuedDcordResult","canReturnDcordTokenResult","returnCancelledDcordTokens","processDcordBoostOrder"];
  vm.runInNewContext(names.map(fn).join("\n")+";this.run=processDcordBoostOrder;",scope);
  return {run:scope.run,saved,submissions,scheduled,returned,scope};
}
const base={uniqid:"boost",boostProvider:"salta7",provider:"dcord",amount:2,useProxy:true,concurrency:1};

test("BoostsPanel orders reserve only regular stock and reject unsupported options before reservation", async () => {
  const api = createRoute();
  const boostProvider = "boostspanel";
  assert.equal((await api.run({ boostProvider, boostStockPool: "rotating" })).statusCode, 400);
  assert.equal((await api.run({ boostProvider, humanizerPackageId: "package" })).statusCode, 400);
  assert.equal(api.remaining, undefined);
  assert.equal(api.rotatingReservations.length, 0);
  assert.equal((await api.run({ boostProvider })).statusCode, 200);
  assert.equal(api.saved[0].boostProvider, boostProvider);
  assert.equal(api.saved[0].useProxy, false);
  assert.deepEqual(api.assigned, [["token1", "token2"]]);
  assert.equal(api.proxyReservations.length, 0);
  assert.equal(api.processing.length, 1);
});

test("BoostsPanel resumes queued accounts without resending an interrupted or unconfirmed account", async () => {
  const sent = [];
  const api = worker(null, {
    runBoostsPanelBoost: (stockLine, invite) => runBoostsPanelBoost(stockLine, invite, async (_url, request) => {
      const { tokens: [token] } = JSON.parse(request.body);
      sent.push(token);
      if (token === "unconfirmed") throw new Error("No response");
      return Response.json({ ok: true, mode: "boost", stats: { submitted: 1, ok: 1, used_tokens: 1 }, used_tokens: [token] });
    })
  });
  const run = fn("runDcordBoostToken");
  vm.runInNewContext(run + ";this.runDcordBoostToken=runDcordBoostToken;", api.scope);
  const order = { ...base, boostProvider: "boostspanel", amount: 6,
    dcordResults: [{ status: "joining" }, { status: "queued" }, { status: "queued" }] };
  const tokens = ["interrupted", "unconfirmed", "unsent"];
  await api.run(order, tokens, "invite");
  assert.deepEqual(sent, ["unconfirmed"]);
  assert.deepEqual(api.scheduled, [["boost", 1]]);
  await api.run(api.saved.at(-1), tokens, "invite");
  assert.deepEqual(sent, ["unconfirmed", "unsent"]);
  const final = api.saved.at(-1);
  assert.equal(final.added, 1);
  assert.equal(final.status, "WAITING");
  assert.equal(final.nextRetryAt, null);
  assert.deepEqual(final.dcordResults.map(item => item.status), ["verifying", "verifying", "partial"]);
  assert.deepEqual(api.returned, []);
});

test("delivery cancellation during preparation prevents submission and returns only queued accounts", async () => {
  const api = worker({}, { recordUsedBoostToken: async () => { api.scope.dcordOrderCancelledJobs.add("boost"); return { id: "usage" }; } });
  await api.run({ ...base, amount: 4 }, ["first", "second"], "invite");
  assert.equal(api.submissions.length, 0);
  assert.deepEqual(api.returned, ["first", "second"]);
  assert.equal(api.saved.at(-1).status, "ERROR");
  assert.equal(api.saved.at(-1).deliveryCancelled, true);
  assert.equal(api.saved.at(-1).autoReplaceStopped, "delivery_cancelled");
  assert.equal(api.scheduled.length, 0);
});

test("cancelling an accepted task retains its ID and never submits the next account", async () => {
  const api = worker({}, { runDcordBoostToken: async (_token, _invite, options) => {
    await options.onTaskCreated("accepted-job", { submittedTokenPreview: "…AB12" });
    api.scope.dcordOrderCancelledJobs.add("boost");
    assert.equal(await options.shouldCancel(), true);
    return { status: "verifying", dcordTaskId: "accepted-job", taskPending: true, transportUncertain: true };
  } });
  await api.run({ ...base, amount: 4 }, ["accepted", "queued"], "invite");
  const final = api.saved.at(-1);
  assert.equal(final.status, "ERROR");
  assert.equal(final.dcordResults[0].dcordTaskId, "accepted-job");
  assert.equal(final.dcordResults[0].submittedTokenPreview, "…AB12");
  assert.equal(final.dcordResults[1].submittedTokenPreview, undefined);
  assert.equal(final.dcordResults[0].transportUncertain, true);
  assert.deepEqual(api.returned, ["queued"]);
  assert.equal(api.scheduled.length, 0);
});

test("Pause remains resumable and cannot submit an account after preparation finishes", async () => {
  let pause = true;
  const api = worker({ status: "joined + boosted", boostCount: 2, boosted: true }, {
    recordUsedBoostToken: async () => { if (pause) api.scope.dcordOrderPausedJobs.add("boost"); return { id: "usage" }; }
  });
  await api.run(base, ["account"], "invite");
  const paused = api.saved.at(-1);
  assert.equal(paused.status, "PAUSED");
  assert.equal(paused.deliveryCancelled, undefined);
  assert.equal(paused.dcordResults[0].status, "queued");
  assert.equal(api.submissions.length, 0);
  assert.equal(api.returned.length, 0);
  pause = false;
  api.scope.dcordOrderPausedJobs.delete("boost");
  await api.run({ ...paused, deliveryPaused: false, status: "PROCESS" }, ["account"], "invite");
  assert.equal(api.submissions.length, 1);
  assert.equal(api.saved.at(-1).status, "COMPLETED");
});

test("one worker failure cannot release the order while another Salta7 submission is still active", async () => {
  let release, historyFailed;
  const gate = new Promise(resolve => { release = resolve; });
  const failed = new Promise(resolve => { historyFailed = resolve; });
  const calls = [];
  const api = worker(null, {
    recordUsedBoostToken: async ({ token }) => ({ id: `usage-${token}` }),
    updateUsedBoostTokenResult: async id => { if (id === "usage-fast") { historyFailed(); throw Error("History write failed"); } },
    runDcordBoostToken: async (token, _invite, options) => {
      calls.push(token);
      if (token === "slow") await gate;
      await options.onTaskCreated(`job-${token}`, {});
      return { status: "joined + boosted", boosted: true, boostCount: 2, dcordTaskId: `job-${token}` };
    }
  });
  const run = api.run({ ...base, amount: 6, concurrency: 2 }, ["slow", "fast", "queued"], "invite").catch(error => error);
  try {
    await failed; await new Promise(setImmediate);
    assert.equal(api.scope.dcordOrderProcessingJobs.has("boost"), true);
  } finally { release(); await run; }
  assert.deepEqual(calls, ["slow", "fast"]);
  const final = api.saved.at(-1);
  assert.equal(final.added, 4);
  assert.equal(final.dcordResults[0].dcordTaskId, "job-slow");
  assert.equal(final.dcordResults[1].boostCount, 2);
  assert.equal(final.dcordResults[2].status, "queued");
  assert.equal(api.scheduled.length, 1);
  assert.equal(api.scope.dcordOrderProcessingJobs.has("boost"), false);
});

test("a transient accepted-job save failure does not poison later progress or lose the ID", async () => {
  const writes = []; let fail = true, creates = 0;
  const client = createSalta7Client({ loadKey: async () => "test-key", fetch: async url => {
    if (url.pathname === "/task/create") { creates++; return Response.json({ job_id: "saved-job" }); }
    if (url.pathname === "/task/status") return Response.json({ job_id: "saved-job", status: "completed", total: 1 });
    if (url.pathname === "/task/items") return Response.json({ job_id: "saved-job", items: [{ line: "test-token", status: "joined", boosts: 2 }] });
    assert.fail(url.pathname);
  } });
  const api = worker(null, {
    saveTrackedOrderPayload: async order => {
      if (fail && order.dcordResults[0]?.dcordTaskId) { fail = false; throw Error("Temporary database outage"); }
      writes.push(structuredClone(order));
    }, runDcordBoostToken: (token, invite, options) => client.run(token, invite, options)
  });
  await api.run(base, ["test-token"], "invite");
  assert.equal(writes.at(-1).dcordResults[0].dcordTaskId, "saved-job");
  assert.equal(api.scheduled.length, 1);
  await api.run(writes.at(-1), ["test-token"], "invite");
  assert.equal(creates, 1);
  assert.equal(writes.at(-1).added, 2);
  assert.equal(writes.at(-1).status, "COMPLETED");
});

test("history preparation errors keep unsubmitted accounts queued for safe recovery", async () => {
  let fail = true;
  const api = worker({ status: "joined + boosted", boosted: true, boostCount: 2 }, {
    recordUsedBoostToken: async () => { if (fail) { fail = false; throw Error("History unavailable"); } return { id: "usage" }; }
  });
  await assert.rejects(api.run(base, ["test-token"], "invite"), /History unavailable/);
  assert.equal(api.submissions.length, 0);
  assert.equal(api.saved.at(-1).dcordResults[0].status, "queued");
  assert.equal(api.scheduled.length, 1);
  await api.run(api.saved.at(-1), ["test-token"], "invite");
  assert.equal(api.submissions.length, 1);
  assert.equal(api.saved.at(-1).added, 2);
});

test("manual Salta7 retry submits only the requeued account as a fresh task", async () => {
  const api = worker({ success: true, status: "joined + boosted", boosted: true, boostCount: 2 });
  await api.run({ ...base, amount: 6, dcordResults: [
    { token: "done", status: "joined + boosted", boosted: true, boostCount: 2 },
    { token: "retry", status: "queued", joinStatus: "waiting", boostStatus: "waiting", usedTokenId: "same-usage", retryCount: 1, retrying: true },
    { token: "other-failure", status: "error", joinStatus: "failed", boostStatus: "failed", dcordTaskId: "old-failed-job", boostCount: 0 }
  ] }, ["done", "retry", "other-failure"], "invite");
  assert.equal(api.submissions.length, 1);
  assert.equal(api.submissions[0].token, "retry");
  assert.equal(api.submissions[0].options.existingTaskId, undefined);
  const final = api.saved.at(-1);
  assert.equal(final.added, 4);
  assert.equal(final.dcordResults[1].usedTokenId, "same-usage");
  assert.equal(final.dcordResults[1].boostCount, 2);
  assert.equal(final.dcordResults[2].status, "error");
});

test("Boost runtime retains saved limits up to 15 and still defaults to 4", () => {
  const scope = { defaultDcordBoostConcurrency: BOOST_CONCURRENCY_DEFAULT, BOOST_CONCURRENCY_MAX };
  vm.runInNewContext(fn("normalizeDcordBoostConcurrency") + ";this.normalize=normalizeDcordBoostConcurrency;", scope);
  for (const [value, expected] of [[undefined, 4], [1, 1], [4, 4], [5, 5], [15, 15], [16, 15]]) {
    assert.equal(scope.normalize(value), expected);
  }
});

test("production Boost worker runs 15 accounts concurrently when the order limit is 15", async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const api = worker(async () => { await gate; return { status: "joined + boosted", joinStatus: "joined", boostStatus: "boosted", boostCount: 2 }; });
  const tokens = Array.from({ length: 30 }, (_, index) => `token-${index}`);
  const run = api.run({ ...base, amount: 60, concurrency: 15 }, tokens, "invite");
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(api.submissions.length, 15);
  } finally { release(); await run; }
  assert.equal(api.submissions.length, 30);
  assert.equal(api.saved.at(-1).added, 60);
  assert.equal(api.saved.at(-1).concurrency, 15);
});

test("production worker counts actual partial boosts and stores Salta7 service without proxy traffic",async()=>{
  const api=worker({status:"partial",joinStatus:"joined",boostStatus:"partial",boostCount:1,dcordTaskId:"saved-job"});
  await api.run(base,["token"],"invite");
  assert.equal(api.submissions[0].options.boostProvider,"salta7");assert.equal(api.submissions[0].options.proxy,undefined);
  assert.equal(api.saved.at(-1).added,1);assert.equal(api.saved.at(-1).status,"PARTIAL");assert.equal(api.saved.at(-1).boostProvider,"salta7");
  assert.ok(api.saved.some(order=>order.dcordResults[0]?.dcordTaskId==="saved-job"));
});

test("pending Salta7 jobs schedule another status check with the saved job, never a new submission",async()=>{
  const api=worker({status:"verifying",taskPending:true,transportUncertain:true,dcordTaskId:"saved-job"});
  await api.run({...base,dcordResults:[{status:"verifying",dcordTaskId:"saved-job"}]},["token"],"invite");
  assert.equal(api.submissions[0].options.existingTaskId,"saved-job");assert.equal(api.saved.at(-1).status,"WAITING");assert.equal(api.scheduled.length,1);
});

test("an interrupted Salta7 create without a saved job ID cannot be submitted twice",async()=>{
  const api=worker({});
  await api.run({...base,dcordResults:[{status:"joining"}]},["token"],"invite");
  assert.equal(api.submissions.length,0);assert.equal(api.saved.at(-1).dcordResults[0].transportUncertain,true);
});

test("confirmed unused tokens return to stock, but server restrictions stop queued submissions",async()=>{
  const unused=worker({status:"not_used",boostCount:0});await unused.run(base,["token"],"invite");
  assert.deepEqual(unused.returned,["token"]);assert.equal(unused.saved.at(-1).dcordResults[0].status,"returned");
  const restricted=worker({status:"error",serverBlocked:true,boostCount:0});await restricted.run({...base,amount:4},["one","two"],"invite");
  assert.equal(restricted.submissions.length,1);assert.equal(restricted.saved.at(-1).status,"PAUSED");assert.equal(restricted.scheduled.length,0);
});

test("replacement cannot recycle a Salta7 or BoostsPanel token with an unknown or pending outcome",async()=>{
  const path = "/api/dcord/boost-orders/:uniqid/replace-token";
  for (const boostProvider of ["salta7", "boostspanel"]) for (const result of [{status:"verifying",transportUncertain:true},{status:"verifying",dcordTaskId:"accepted-job",taskPending:true}]) {
    let handler;
    const scope={app:{post:(_path,_auth,callback)=>{handler=callback}},requireSession(){},dcordOrderProcessingJobs:new Set(),getBoostProviderName,
      pool:{query:async()=>({rows:[{payload:{...base,boostProvider,status:"WAITING",dcordResults:[result]}}]})},isDcordUpstreamVerificationMessage:()=>false};
    vm.runInNewContext(["isDcordTaskPendingResult","isDcordUnconfirmedRunningResult","isDcordCloudflareBlockedResult","isRunnableDcordResult","isUncertainDcordTransportResult","replaceDcordBoostTokenHandler"].map(fn).join("\n")+"\n"+route(path), {...scope, withOrderReplacementLock: async (_pool, _id, work) => work()});
    const res=response();await handler({params:{uniqid:"boost"},body:{resultIndex:0}},res,error=>{throw error});assert.equal(res.statusCode,409);
  }
});

test("Salta7 Re-join persists accepted job IDs and resumes them without submitting again",async()=>{
  const jobs=[],calls=[];
  const scope={redactToken:()=>"masked",normalizeDcordBoostConcurrency:()=>1,dcordRejoinJobs:new Set(),saveDcordRejoinJob:async(_id,job)=>jobs.push(structuredClone(job)),
    forEachWithConcurrency:async(items,_limit,callback)=>{for(let i=0;i<items.length;i++)await callback(items[i],i)},
    runDcordBoostToken:async(_token,_invite,options)=>{calls.push(options);await options.onTaskCreated("rejoin-job");return {taskPending:true,transportUncertain:true,dcordTaskId:"rejoin-job",status:"verifying"}}};
  vm.runInNewContext(fn("runDcordOrderRejoin")+";this.run=runDcordOrderRejoin;",scope);
  await scope.run({...base,serverInvite:"invite",useProxy:false},["token"],[]);
  assert.equal(calls[0].boostProvider,"salta7");assert.equal(calls[0].boost,false);
  const final=jobs.at(-1);assert.equal(final.results[0].dcordTaskId,"rejoin-job");
  await scope.run({...base,serverInvite:"invite",useProxy:false,dcordRejoinJob:final},["token"],[]);assert.equal(calls[1].existingTaskId,"rejoin-job");
});


test("Rotating creation uses Salta7 by default and reserves no delivery proxies", async () => {
  for (const boostProvider of ["salta7", undefined]) {
    const api = createRoute(); await api.run({ boostProvider, boostStockPool: "rotating", amount: 2 });
    assert.equal(api.saved[0].useProxy, false); assert.equal(api.proxyReservations.length, 0);
    assert.equal(api.saved[0].boostProvider, "salta7");
    assert.deepEqual(Array.from(api.processing[0][1]), ["rotating-token"]);
  }
});


test("Rotating rejects Dcord before reserving accounts, consuming stock or creating tasks", async () => {
  const api = createRoute();
  const res = await api.run({ boostProvider: "dcord", boostStockPool: "rotating", amount: 2 });
  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /Salta7 only/);
  for (const writes of [api.saved, api.processing, api.rotatingReservations, api.proxyReservations, api.assigned]) assert.equal(writes.length, 0);
  assert.equal(api.remaining, undefined);
});

test("new Rotating orders persist custom days for reservation, processing and response with Salta7", async () => {
  for (const boostProvider of ["salta7", undefined]) for (const days of [undefined, 7, 14, 45, 87]) {
    const api = createRoute();
    const res = await api.run({ boostProvider, boostStockPool: "rotating", rotatingDurationDays: days });
    assert.equal(res.statusCode, 200);
    const expected = days ?? 30;
    assert.equal(api.rotatingReservations[0][1].rotatingDurationDays, expected);
    assert.equal(api.saved[0].rotatingDurationDays, expected);
    assert.equal(api.processing[0][0].rotatingDurationDays, expected);
    assert.equal(res.body.rotatingDurationDays, expected);
    assert.equal(api.remaining, undefined);
  }
});

test("invalid custom days cannot reserve accounts or write an order; regular orders keep monthly durations", async () => {
  for (const days of [6, 88, 14.5, "14", null, 0]) {
    const api = createRoute();
    assert.equal((await api.run({ boostStockPool: "rotating", rotatingDurationDays: days })).statusCode, 400);
    assert.equal(api.rotatingReservations.length, 0);
    assert.equal(api.saved.length, 0);
    assert.equal(api.assigned.length, 0);
    assert.equal(api.proxyReservations.length, 0);
  }
  const regular = createRoute();
  assert.equal((await regular.run({ rotatingDurationDays: 7 })).statusCode, 200);
  assert.equal(regular.saved[0].rotatingDurationDays, undefined);
  assert.equal(regular.saved[0].duration, 1);
});

test("Boost availability counts only accounts covering the requested days plus buffer, with legacy 30-day default", async () => {
  const routeNode = ast.statements.find(node => ts.isExpressionStatement(node) && ts.isCallExpression(node.expression)
    && node.expression.expression.getText(ast) === "app.get" && node.expression.arguments[0]?.text === "/api/dcord/boost-stock");
  const now = Date.now();
  const rows = [20, 40, 90].map(days => ({ status: "available", expiresAt: new Date(now + days * 86400_000).toISOString() }));
  rows.push({ status: "reserved", expiresAt: new Date(now + 90 * 86400_000).toISOString() });
  let handler, reads = 0;
  const scope = { ...rotatingDuration, app: { get: (_path, _auth, fn) => { handler = fn; } }, requireSession() {},
    loadBoostTokenStock: async () => { reads++; return {}; }, summarizeBoostTokenStock: () => ({ oneMonth: 10, threeMonth: 5 }),
    rotatingBoostStock: { list: async () => rows }
  };
  vm.runInNewContext(routeNode.getText(ast), scope);
  for (const [days, maximum] of [[7, 6], [14, 6], [30, 4], [45, 2], [undefined, 4]]) {
    const res = response();
    await handler({ query: { pool: "rotating", duration: "1", ...(days === undefined ? {} : { rotatingDurationDays: String(days) }) } }, res, error => { throw error; });
    assert.equal(res.body.maximum, maximum);
  }
  const previousReads = reads;
  for (const days of ["", "0", "6", "88", "14.5", "bad"]) {
    const res = response();
    await handler({ query: { pool: "rotating", rotatingDurationDays: days } }, res, error => { throw error; });
    assert.equal(res.statusCode, 400);
  }
  assert.equal(reads, previousReads);
});

test("order token-format choice preserves all original stock and assignment fields", async () => {
  const token = "email:password:account-token:2fa-secret";
  const waiting = "other:password:waiting-token:waiting-2fa";
  for (const boostStockPool of ["regular", "rotating"]) for (const removeTwoFactor of [true, false]) {
    const stock = { oneMonth: [token, waiting], threeMonth: [] };
    const api = createRoute(stock, [token]);
    await api.run({ boostProvider: "salta7", boostStockPool, amount: 2, removeTwoFactor });
    assert.equal(api.saved[0].removeTwoFactor, removeTwoFactor);
    assert.deepEqual(api.assigned[0], [token]); assert.deepEqual(Array.from(api.processing[0][1]), [token]);
    assert.deepEqual(stock.oneMonth, [token, waiting]);
    if (boostStockPool === "regular") assert.deepEqual(Array.from(api.remaining.oneMonth), [waiting]);
  }
});

test("Rotating replacement reservations inherit the saved day period with either provider", async () => {
  for (const boostProvider of ["salta7", "dcord"]) {
    const order = { ...base, boostProvider, boostStockPool: "rotating", rotatingDurationDays: 14, duration: 1,
      status: "PARTIAL", serverInvite: "invite", dcordResults: [{ status: "error", boostCount: 0 }] };
    const reservations = [], saved = [];
    const scope = { ...rotatingDuration, pool: { query: async () => ({ rows: [{ payload: order }] }) }, dcordOrderProcessingJobs: new Set(),
      extractDiscordInviteCode: value => value, loadBoostTokenStock: async () => ({ oneMonth: [], threeMonth: [] }),
      rotatingBoostStock: { reserveForDelivery: async (...args) => { reservations.push(args); return { tokens: ["replacement"], proxies: [] }; } },
      loadDcordOrderTokens: async () => ["previous"], saveDcordOrderTokens: async () => {},
      saveTrackedOrderPayload: async value => saved.push(value), redactToken: () => "masked", isDcordUpstreamVerificationMessage: () => false
    };
    vm.runInNewContext(["isDcordTaskPendingResult", "isDcordUnconfirmedRunningResult", "isDcordCloudflareBlockedResult", "isRunnableDcordResult", "isUncertainDcordTransportResult", "getDcordResultBoostCount", "createQueuedDcordResult", "replaceDcordBoostTokenHandler"].map(fn).join("\n") + ";this.run=replaceDcordBoostTokenHandler", scope);
    const res = response();
    await scope.run({ params: { uniqid: "boost" }, body: { resultIndex: 0 } }, res, error => { throw error; }, { automatic: true, deferDelivery: true });
    assert.equal(res.statusCode, 200);
    assert.equal(reservations[0][1].rotatingDurationDays, 14);
    assert.equal(reservations[0][2], 0);
    assert.equal(saved[0].rotatingDurationDays, 14);
    assert.equal(res.body.order.rotatingDurationDays, 14);
  }
});

test("used-token history keeps custom Rotating days across normalization and defaults legacy rows to 30", async () => {
  let history = [];
  const scope = { ...rotatingDuration, crypto: { randomUUID: () => "usage-id" }, redactToken: () => "masked",
    mutateUsedBoostTokenHistory: async mutate => { history = mutate(history); }
  };
  vm.runInNewContext(fn("recordUsedBoostToken") + "\n" + fn("normalizeUsedBoostTokenHistory"), scope);
  await scope.recordUsedBoostToken({ token: "token", duration: 1, order: { uniqid: "order", boostStockPool: "rotating", rotatingDurationDays: 14 } });
  assert.equal(history[0].rotatingDurationDays, 14);
  assert.equal(scope.normalizeUsedBoostTokenHistory(history)[0].rotatingDurationDays, 14);
  delete history[0].rotatingDurationDays;
  assert.equal(scope.normalizeUsedBoostTokenHistory(history)[0].rotatingDurationDays, 30);
});

test("an aged custom reservation is not dispatched and reports the saved period", async () => {
  const api = worker({ status: "success", boostCount: 2 });
  await api.run({ ...base, boostStockPool: "rotating", rotatingDurationDays: 14 }, ["token"], "invite");
  assert.equal(api.submissions.length, 0);
  assert.equal(api.saved.at(-1).dcordResults[0].status, "insufficient_duration");
  assert.match(api.saved.at(-1).dcordResults[0].boostMessage, /14-day delivery/);
});

test("invalid token-format flags reject the order before any reservation", async () => {
  const api = createRoute(); const result = await api.run({ removeTwoFactor: "false" });
  assert.equal(result.statusCode, 400); assert.equal(api.saved.length, 0); assert.equal(api.assigned.length, 0);
});

test("delivery and resumed jobs forward the saved request-format choice", async () => {
  for (const removeTwoFactor of [true, false]) {
    const api = worker({ status: "joined + boosted", boostCount: 2, dcordTaskId: "saved-job" });
    await api.run({ ...base, removeTwoFactor, dcordResults: [{ status: "verifying", dcordTaskId: "saved-job" }] }, ["email:password:token:2fa"], "invite");
    assert.equal(api.submissions[0].options.removeTwoFactor, removeTwoFactor);
    assert.equal(api.submissions[0].token, "email:password:token:2fa");
    assert.equal(api.saved.at(-1).removeTwoFactor, removeTwoFactor);
  }
});
