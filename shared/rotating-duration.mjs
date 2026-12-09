export const ROTATING_DAY_MS = 86400_000;
export const ROTATING_DEFAULT_DAYS = 30;
export const ROTATING_MIN_DAYS = 7;
export const ROTATING_BUFFER_DAYS = 3;
export const ROTATING_SUBSCRIPTION_DAYS = 90;
export const ROTATING_MAX_DAYS = ROTATING_SUBSCRIPTION_DAYS - ROTATING_BUFFER_DAYS;

export function isValidRotatingDurationDays(value) {
  return Number.isSafeInteger(value) && value >= ROTATING_MIN_DAYS && value <= ROTATING_MAX_DAYS;
}

export function getRotatingDurationDays(order) {
  return isValidRotatingDurationDays(order?.rotatingDurationDays) ? order.rotatingDurationDays : ROTATING_DEFAULT_DAYS;
}

// Older inventory rows were transferred exclusively from the 3-month pool.
export function getRotatingSubscriptionDays(row) {
  return row?.subscriptionMonths === 1 ? 30 : ROTATING_SUBSCRIPTION_DAYS;
}

export function isRotatingAccountAvailable(row, days = ROTATING_DEFAULT_DAYS, now = Date.now()) {
  return row.status === "available" && isValidRotatingDurationDays(days)
    && (row.expiresAt ? Date.parse(row.expiresAt) >= now + (days + ROTATING_BUFFER_DAYS) * ROTATING_DAY_MS
      : getRotatingSubscriptionDays(row) >= days + ROTATING_BUFFER_DAYS);
}
