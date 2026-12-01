import test from "node:test";
import assert from "node:assert/strict";
import { registerBoostConcurrencySettings, validateBoostConcurrencySettings } from "./boost-concurrency-settings.mjs";

test("Boost concurrency accepts only whole account limits from 1 to 15", () => {
  for (const boosts of [1, 2, 3, 4, 5, 14, 15]) assert.deepEqual(validateBoostConcurrencySettings({ boosts }), { boosts });
  for (const value of [null, {}, { boosts: "2" }, { boosts: true }, { boosts: 0 }, { boosts: 16 }, { boosts: 1.5 }, { boosts: NaN }]) {
    assert.throws(() => validateBoostConcurrencySettings(value), { statusCode: 400 });
  }
});

test("authenticated Boost settings default to 4 and persist across readers; invalid writes preserve the limit", async () => {
  const routes = new Map();
  const requireSession = () => {};
  let stored = null;
  const io = {
    requireSession,
    load: async key => { assert.equal(key, "boost_concurrency"); return stored; },
    save: async (key, value) => { assert.equal(key, "boost_concurrency"); stored = value; }
  };
  const app = Object.fromEntries(["get", "put"].map(method => [method, (path, auth, handler) => {
    assert.equal(auth, requireSession); routes.set(`${method} ${path}`, handler);
  }]));
  const read = registerBoostConcurrencySettings(app, io);
  const secondRead = registerBoostConcurrencySettings({ get() {}, put() {} }, io);
  async function invoke(method, body) {
    const res = { set(name, value) { assert.equal(name, "Cache-Control"); assert.equal(value, "no-store"); return this; }, json(value) { this.body = value; return this; } };
    let error;
    await routes.get(`${method} /api/settings/boost-concurrency`)({ body }, res, err => { error = err; });
    return { body: res.body, error };
  }
  assert.deepEqual((await invoke("get")).body, { boosts: 4 });
  for (const boosts of [1, 3, 4, 15]) {
    assert.deepEqual((await invoke("put", { boosts })).body, { boosts });
    assert.deepEqual(await secondRead(), { boosts });
  }
  assert.equal((await invoke("put", { boosts: 16 })).error.statusCode, 400);
  assert.deepEqual(await read(), { boosts: 15 });
  stored = '{"boosts":16}';
  assert.equal((await invoke("get")).error.statusCode, 400);
  await assert.rejects(secondRead, { statusCode: 400 });
});

test("Boost settings storage failures propagate without reporting success", async () => {
  const routes = new Map();
  const failure = new Error("Storage unavailable");
  const app = Object.fromEntries(["get", "put"].map(method => [method, (_path, _auth, handler) => routes.set(method, handler)]));
  registerBoostConcurrencySettings(app, { requireSession() {}, load: async () => { throw failure; }, save: async () => { throw failure; } });
  for (const method of ["get", "put"]) {
    let error;
    await routes.get(method)({ body: { boosts: 2 } }, { json() { assert.fail("Failed storage must not return success"); }, set() { return this; } }, value => { error = value; });
    assert.equal(error, failure);
  }
});
