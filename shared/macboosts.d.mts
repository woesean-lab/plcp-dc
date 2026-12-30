export const MACBOOSTS_MAX_AMOUNT: 30;
export const MACBOOSTS_TYPES: readonly ["1m", "3m", "2weeks", "serverboost"];
export type MacBoostsType = typeof MACBOOSTS_TYPES[number];
export function macBoostsCapacity(stockBoosts: number, allowOddQuantity: boolean): number;
export function isMacBoostsInviteCode(value: unknown): boolean;
