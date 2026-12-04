export const DIRECT_JOIN_MAX_WORKERS = 5;
export function parseDirectJoinConcurrency(value) {
  return value === undefined ? 1 : Number.isInteger(value) && value >= 1 && value <= DIRECT_JOIN_MAX_WORKERS ? value : null;
}
export function directJoinConcurrency(value) {
  return parseDirectJoinConcurrency(value) || 1;
}
