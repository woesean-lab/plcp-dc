export const discordAccountTokenPattern = /^(?:mfa\.[A-Za-z0-9_-]{20,}|[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{20,})$/;

export function maskBoostStockToken(token) {
  return token.length >= 12 ? `…${token.slice(-4)}` : "••••";
}

export function extractBoostStockToken(value) {
  const line = String(value ?? "").trim().replace(/^(?:recovered\|\s*)+/i, "");
  if (!line.includes(":")) return /^[A-Za-z0-9_.-]+$/.test(line) ? line : "";

  const fields = line.split(":");
  // In semicolon exports, the email and the start of the password share a field.
  const firstPossibleToken = /^[^:;\s]+@[^:;\s]+;/.test(fields[0]) ? 1 : 2;
  const accountFields = fields.slice(firstPossibleToken).map(field => field.trim());
  const candidates = accountFields.filter(field => discordAccountTokenPattern.test(field));
  // Standard exports put the token before the optional 2FA field.
  if (accountFields.length <= 2 && candidates[0] !== accountFields[0]) return "";
  return candidates.length === 1 ? candidates[0] : "";
}

export function resolveSubmittedBoostToken(value, preview) {
  if (!preview) return "";
  const token = extractBoostStockToken(value);
  // When the assignment is unavailable, the admin response can contain a redacted token.
  return token && !token.includes("...") && maskBoostStockToken(token) === preview ? token : "";
}
