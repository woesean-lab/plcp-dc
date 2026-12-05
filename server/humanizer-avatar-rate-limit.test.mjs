import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createHumanizerAvatarRateLimit } from "./humanizer-avatar-rate-limit.mjs";

const request = (ip = "192.0.2.1") => ({ ip });

test("ten attempts share a sliding minute across orders; rejected attempts do not extend it", () => {
  let time = 0;
  const consume = createHumanizerAvatarRateLimit({ now: () => time });
  for (let index = 0; index < 10; index++) {
    time = index * 1000;
    consume({ ...request(), params: { uniqid: `order-${index}` } });
  }
  time = 59_001;
  assert.throws(() => consume(request()), { statusCode: 429, retryAfter: 1 });
  time = 60_000;
  consume(request());
  assert.throws(() => consume(request()), { statusCode: 429, retryAfter: 1 });
  time = 61_000;
  consume(request());
  time = 121_000;
  for (let index = 0; index < 10; index++) consume(request());
});

test("different IPv4 clients have independent budgets; mapped IPv4 shares the original budget", () => {
  const consume = createHumanizerAvatarRateLimit({ limit: 1 });
  consume(request());
  consume(request("192.0.2.2"));
  for (const ip of ["192.0.2.1", "::ffff:192.0.2.1", "0:0:0:0:0:ffff:c000:201"]) {
    assert.throws(() => consume(request(ip)), { statusCode: 429 });
  }
});

test("IPv6 spelling and interface address rotation cannot reset a /64 budget", () => {
  const consume = createHumanizerAvatarRateLimit({ limit: 1 });
  consume(request("2001:db8:abcd:12::1"));
  for (const ip of ["2001:0DB8:abcd:0012:0000:0000:0000:0001", "2001:db8:abcd:12:ffff::2"]) {
    assert.throws(() => consume(request(ip)), { statusCode: 429 });
  }
  consume(request("2001:db8:abcd:13::1"));
});

test("missing IP falls back to the connection; invalid identities cannot bypass the limit", () => {
  const consume = createHumanizerAvatarRateLimit({ limit: 1 });
  consume({ socket: { remoteAddress: "192.0.2.1" } });
  assert.throws(() => consume(request()), { statusCode: 429 });
  consume({});
  assert.throws(() => consume(request("invalid")), { statusCode: 429 });
});

test("bounded storage never evicts active limits and reclaims expired entries", () => {
  let time = 0;
  const consume = createHumanizerAvatarRateLimit({ limit: 1, maxEntries: 2, now: () => time });
  consume(request()); consume(request("192.0.2.2"));
  assert.throws(() => consume(request("192.0.2.3")), { statusCode: 429 });
  assert.throws(() => consume(request()), { statusCode: 429 });
  time = 60_000;
  consume(request("192.0.2.3")); consume(request());
});

test("concurrent attempts cannot overspend the budget", async () => {
  const consume = createHumanizerAvatarRateLimit();
  const results = await Promise.allSettled(Array.from({ length: 20 }, async () => consume(request())));
  assert.equal(results.filter(result => result.status === "fulfilled").length, 10);
  for (const result of results.filter(result => result.status === "rejected")) assert.equal(result.reason.statusCode, 429);
});

test("the existing one-hop proxy trust ignores forged addresses prepended to X-Forwarded-For", () => {
  const app = express();
  app.set("trust proxy", 1);
  const consume = createHumanizerAvatarRateLimit({ limit: 1 });
  const forwardedRequest = forwarded => Object.assign(Object.create(app.request), {
    app, socket: { remoteAddress: "127.0.0.1" }, headers: { "x-forwarded-for": forwarded }
  });
  consume(forwardedRequest("198.51.100.1, 192.0.2.1"));
  assert.throws(() => consume(forwardedRequest("198.51.100.2, 192.0.2.1")), { statusCode: 429 });
  consume(forwardedRequest("198.51.100.1, 192.0.2.2"));
  // With proxy trust disabled, changing the header never changes the socket IP budget.
  app.set("trust proxy", false);
  consume(forwardedRequest("192.0.2.3"));
  assert.throws(() => consume(forwardedRequest("192.0.2.4")), { statusCode: 429 });
});
