export const MACBOOSTS_MAX_AMOUNT = 30;
export const MACBOOSTS_TYPES = Object.freeze(["1m", "3m", "2weeks", "serverboost"]);

export function isMacBoostsInviteCode(value) {
  return typeof value === "string" && /^[a-z0-9-]{3,100}$/i.test(value);
}

export function macBoostsCapacity(stockBoosts, allowOddQuantity) {
  const capacity = Math.min(MACBOOSTS_MAX_AMOUNT, stockBoosts);
  return allowOddQuantity ? capacity : capacity - capacity % 2;
}
