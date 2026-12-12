// Customer-visible diagnostics use fixed messages, never raw provider text,
// account identifiers, tokens, proxy URLs or response bodies.
function describeReactionAttempt(value, failed = false) {
  const detail = typeof value === "string" ? value.slice(0, 2000) : "";
  if (!failed && (!detail || /^waiting for|^queued/i.test(detail))) {
    return { message: "Queued. Waiting for reaction processing.", warning: false };
  }
  if (!failed && /^connecting this member/i.test(detail)) {
    return { message: "Connecting a member before sending the reaction.", warning: false };
  }
  if (!failed && /^sending this member/i.test(detail)) {
    return { message: "Sending a member's reaction to Discord.", warning: false };
  }
  const retry = failed ? "" : " Another attempt is queued.";
  let message;
  if (/missing access|missing permissions|\b403\b/i.test(detail)) message = "Members cannot access this message or add reactions.";
  else if (/unknown message|unknown channel|\b404\b/i.test(detail)) message = "The Discord message or channel could not be found.";
  else if (/\b4004\b|\b401\b|token.{0,30}(rejected|invalid)/i.test(detail)) message = "Discord rejected a member's account connection.";
  else if (/\b429\b|rate.?limit/i.test(detail)) message = "Discord temporarily limited reactions.";
  else if (/timed? ?out|timeout|ETIMEDOUT/i.test(detail)) message = "The member connection timed out.";
  else if (/account.{0,100}(matched|unavailable)/i.test(detail)) message = "A member's connection account is unavailable.";
  else if (/access ended|support.*expired/i.test(detail)) message = "Reaction access ended before the reaction could be sent.";
  else if (/\b50[0234]\b|temporarily unavailable/i.test(detail)) message = "The connection service is temporarily unavailable.";
  else if (/gateway|proxy|connect|socket|ECONN|ENOTFOUND|fetch failed/i.test(detail)) message = "Could not establish the member connection.";
  else message = "The reaction attempt failed. No further detail is available.";
  return { message: message + retry, warning: true };
}

export function getReactionRequestFeedback(request) {
  const assignments = Array.isArray(request?.assignments) ? request.assignments : [];
  const pending = assignments.filter(item => !["completed", "failed", "cancelled"].includes(item?.reactionState));
  const attempts = pending.map(item => describeReactionAttempt(item?.reactionDetails));
  const active = attempts.find(item => item.warning) ?? attempts.find(item => /^(Connecting|Sending)/.test(item.message)) ?? attempts[0];
  const dates = assignments.flatMap(item => [item?.reactionUpdatedAt, item?.reactionCompletedAt]).map(Date.parse).filter(Number.isFinite);
  const lastProgressAt = dates.length ? new Date(Math.max(...dates)).toISOString() : undefined;
  const failureMessages = [...new Set(assignments.filter(item => item?.reactionState === "failed")
    .map(item => describeReactionAttempt(item?.reactionDetails, true).message))].slice(0, 25);
  return { ...(active ? { pendingMessage: active.message, pendingWarning: active.warning } : {}),
    ...(lastProgressAt ? { lastProgressAt } : {}), ...(failureMessages.length ? { failureMessages } : {}) };
}
