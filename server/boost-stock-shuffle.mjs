import { randomInt } from "node:crypto";

const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode }); };
// Match the existing stock reader without rewriting the stored credential line.
const tokenKey = token => token.trim().replace(/^(?:recovered\|\s*)+/i, "");

export function shuffleSelectedBoostStock(stock, duration, tokens, randomIndex = randomInt) {
  if (![1, 3].includes(duration)) fail("A valid boost duration is required.");
  if (!Array.isArray(tokens) || tokens.some(token => typeof token !== "string" || !token.trim())) fail("Select at least two stock tokens to shuffle.");
  const selected = new Set(tokens.map(tokenKey));
  if (selected.size < 2) fail("Select at least two stock tokens to shuffle.");
  const key = duration === 3 ? "threeMonth" : "oneMonth";
  const current = stock[key];
  const chosen = current.filter(token => selected.has(tokenKey(token)));
  if (chosen.length !== selected.size) fail("Selected stock changed. Refresh the stock and select tokens again.", 409);
  const shuffled = [...chosen];
  // Fisher–Yates draws from every remaining position, including both ends.
  for (let index = shuffled.length - 1; index > 0; index--) {
    const other = randomIndex(index + 1);
    [shuffled[index], shuffled[other]] = [shuffled[other], shuffled[index]];
  }
  // A very small selection can randomly retain its exact order. Still move it.
  if (shuffled.every((token, index) => token === chosen[index])) shuffled.push(shuffled.shift());
  let index = 0;
  return { stock: { ...stock, [key]: current.map(token => selected.has(tokenKey(token)) ? shuffled[index++] : token) }, shuffled: chosen.length };
}
