import assert from "node:assert/strict";
import test from "node:test";
import { runBoostsPanelBoost } from "./boostspanel.mjs";

const token = `${"A".repeat(24)}.BBBBBB.${"C".repeat(30)}`;
const stockLine = `sample@example.invalid:fake-password:${token}:fake-2fa`;

test("BoostsPanel submits only the extracted token and normalizes documented boost counts", async () => {
  for (const delivered of [0, 1, 2]) {
    let requests = 0;
    const result = await runBoostsPanelBoost(stockLine, "test-invite", async (url, request) => {
      requests += 1;
      assert.equal(url, "https://boostspanel.com/api/boost");
      assert.equal(request.method, "POST");
      assert.deepEqual(request.headers, { Accept: "application/json", "Content-Type": "application/json" });
      assert.equal(request.redirect, "error");
      assert.equal(request.credentials, "omit");
      assert.ok(request.signal instanceof AbortSignal);
      assert.deepEqual(JSON.parse(request.body), { invite: "test-invite", tokens: [token] });
      const used = delivered ? [token] : [];
      return Response.json({ ok: true, mode: "boost", stats: { submitted: 1, ok: delivered, used_tokens: used.length }, used_tokens: used });
    });
    assert.equal(requests, 1);
    assert.equal(result.boostCount, delivered);
    assert.equal(result.boosted, delivered === 2);
    assert.equal(result.transportUncertain, false);
    assert.equal(JSON.stringify(result).includes(token), false);
  }
});

test("BoostsPanel distinguishes explicit rejection from a result that could have delivered boosts", async () => {
  const rejected = await runBoostsPanelBoost(stockLine, "test-invite", async () =>
    Response.json({ ok: false, error: "invalid_invite", debug: stockLine }, { status: 400 }));
  assert.equal(rejected.joinStatus, "not submitted");
  assert.equal(rejected.transportUncertain, false);
  assert.equal(JSON.stringify(rejected).includes(token), false);

  const brokenResponses = [
    () => { throw new Error(stockLine); },
    () => new Response(stockLine, { status: 502 }),
    () => Response.json({ ok: true, mode: "boost", stats: { submitted: 1, ok: 2, used_tokens: 1 }, used_tokens: ["other-token"] }),
    () => Response.json({ ok: true, mode: "boost", stats: { submitted: 1, ok: 3, used_tokens: 1 }, used_tokens: [token] })
  ];
  for (const respond of brokenResponses) {
    let requests = 0;
    const result = await runBoostsPanelBoost(stockLine, "test-invite", async () => { requests += 1; return respond(); });
    assert.equal(requests, 1);
    assert.equal(result.transportUncertain, true);
    assert.equal(result.status, "verifying");
    assert.equal(JSON.stringify(result).includes(token), false);
  }
});
