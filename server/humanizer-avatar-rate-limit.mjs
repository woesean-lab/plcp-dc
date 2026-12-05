import { isIP } from "node:net";

function clientKey(req) {
  // Use Express's configured proxy trust, never a caller-supplied header directly.
  const address = req.ip || req.socket?.remoteAddress || "";
  if (isIP(address) === 4) return address;
  if (isIP(address) !== 6) return "unknown";
  const canonical = new URL(`http://[${address}]/`).hostname.slice(1, -1);
  const [left, right] = canonical.split("::");
  const head = left ? left.split(":") : [];
  const tail = right ? right.split(":") : [];
  const parts = right === undefined ? head : [...head, ...Array(8 - head.length - tail.length).fill("0"), ...tail];
  const words = parts.map(part => Number.parseInt(part, 16));
  if (words.slice(0, 5).every(word => word === 0) && words[5] === 0xffff) {
    return [words[6] >> 8, words[6] & 255, words[7] >> 8, words[7] & 255].join(".");
  }
  // Rotating addresses within one IPv6 /64 must share the same upload budget.
  return words.slice(0, 4).map(word => word.toString(16)).join(":") + "::/64";
}

export function createHumanizerAvatarRateLimit({ now = Date.now, limit = 10, windowMs = 60_000, maxEntries = 10_000 } = {}) {
  const attempts = new Map();
  let nextCleanup = 0;
  const reject = retryAfter => {
    throw Object.assign(new Error(`Too many avatar uploads. Try again in ${retryAfter} seconds.`), {
      statusCode: 429, expose: true, retryAfter
    });
  };
  return req => {
    const time = now();
    if (time >= nextCleanup) {
      for (const [key, timestamps] of attempts) {
        if (timestamps[timestamps.length - 1] <= time - windowMs) attempts.delete(key);
      }
      nextCleanup = time + windowMs;
    }
    const key = clientKey(req);
    const timestamps = (attempts.get(key) ?? []).filter(value => value > time - windowMs);
    if (timestamps.length >= limit) reject(Math.max(1, Math.ceil((timestamps[0] + windowMs - time) / 1000)));
    // Keep memory bounded without evicting active clients and resetting their limits.
    if (!attempts.has(key) && attempts.size >= maxEntries) reject(Math.ceil(windowMs / 1000));
    timestamps.push(time);
    attempts.set(key, timestamps);
  };
}
