import test from "node:test";
import assert from "node:assert/strict";
import { shuffleSelectedBoostStock } from "./boost-stock-shuffle.mjs";

test("selected credentials shuffle across the entire pool while unselected positions and the other duration stay unchanged", () => {
  const source = { oneMonth: ["email:password:token-a:2fa", "keep-1", "token-b", "keep-2", "token-c"], threeMonth: ["three-month"] };
  const before = structuredClone(source);
  const selected = [source.oneMonth[0], source.oneMonth[2], source.oneMonth[4]];
  const bounds = [];
  const result = shuffleSelectedBoostStock(source, 1, selected, maximum => { bounds.push(maximum); return 0; });
  assert.deepEqual(bounds, [3, 2]);
  assert.deepEqual(result.stock.oneMonth, ["token-b", "keep-1", "token-c", "keep-2", "email:password:token-a:2fa"]);
  assert.deepEqual(result.stock.threeMonth, source.threeMonth);
  assert.equal(result.shuffled, 3); assert.deepEqual(source, before);
});

test("1173-token selections remain exact permutations and the shuffle visits every position", () => {
  const tokens = Array.from({ length: 1173 }, (_, index) => `sample-${index}`);
  let draws = 0;
  const result = shuffleSelectedBoostStock({ oneMonth: [], threeMonth: tokens }, 3, tokens, maximum => { draws++; return maximum - 2; });
  assert.equal(draws, 1172);
  assert.deepEqual([...result.stock.threeMonth].sort(), [...tokens].sort());
  assert.equal(new Set(result.stock.threeMonth).size, 1173);
  assert.notDeepEqual(result.stock.threeMonth, tokens);
  assert.deepEqual(result.stock.oneMonth, []);
});

test("an unchanged random draw still moves a small selection", () => {
  const result = shuffleSelectedBoostStock({ oneMonth: ["a", "b"], threeMonth: [] }, 1, ["a", "b"], maximum => maximum - 1);
  assert.deepEqual(result.stock.oneMonth, ["b", "a"]);
});

test("legacy recovered labels match the displayed tokens while stored full credential lines remain exact", () => {
  const first = " recovered| recovered| mail:password:token-a:2fa ";
  const second = "recovered|token-b";
  const result = shuffleSelectedBoostStock({ oneMonth: [first, "keep", second], threeMonth: [] }, 1, ["mail:password:token-a:2fa", "token-b"]);
  assert.deepEqual(result.stock.oneMonth, [second, "keep", first]);
});

test("invalid or stale selections cannot change stock or introduce arbitrary tokens", () => {
  const source = { oneMonth: ["a", "b"], threeMonth: ["c", "d"] };
  const before = structuredClone(source);
  for (const [duration, tokens, statusCode] of [["1", ["a", "b"], 400], [2, ["a", "b"], 400],
    [1, [], 400], [1, ["a"], 400], [1, ["a", "a"], 400], [1, ["a", null], 400],
    [1, ["a", "missing"], 409], [1, ["c", "d"], 409]]) {
    assert.throws(() => shuffleSelectedBoostStock(source, duration, tokens), { statusCode });
    assert.deepEqual(source, before);
  }
});
