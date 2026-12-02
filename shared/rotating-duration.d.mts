export const ROTATING_DAY_MS: number;
export const ROTATING_DEFAULT_DAYS: number;
export const ROTATING_MIN_DAYS: number;
export const ROTATING_BUFFER_DAYS: number;
export const ROTATING_SUBSCRIPTION_DAYS: number;
export const ROTATING_MAX_DAYS: number;
export function isValidRotatingDurationDays(value: unknown): value is number;
export function getRotatingDurationDays(order?: { rotatingDurationDays?: number | null } | null): number;
export function isRotatingAccountAvailable(row: { status: string; expiresAt?: string | null }, days?: number, now?: number): boolean;
