// Adapter for the existing Dcord async worker. Never fall back to another
// provider, buy accounts, or request boosts for a Members Directly order.
export function createCommunityDcordJoinClient({ run, loadKey }) {
  return { async run(token, invite, options) {
    if (!options.existingTaskId && !String(options.proxy ?? "").trim()) return { status: "error", success: false, boostMessage: "Dcord Join requires an assigned Onliner proxy.", transportUncertain: false };
    let key;
    try { key = await loadKey(); }
    catch { return { status: "queued", providerBlocked: true, boostMessage: "Configure the Dcord API key in Settings.", transportUncertain: false }; }
    const result = await run(token, invite, { ...options, boostProvider: "dcord", boost: false, verifyTaskIdentity: true });
    const secrets = [token, key, options.proxy];
    try { const proxy = new URL(options.proxy); secrets.push(decodeURIComponent(proxy.username), decodeURIComponent(proxy.password)); } catch {}
    const rawMessage = String(result.boostMessage || "Dcord Join task finished.");
    let message = rawMessage;
    for (const secret of [...new Set(secrets.filter(Boolean))].sort((a, b) => b.length - a.length)) {
      message = message.split(secret).join("[redacted]").split(encodeURIComponent(secret)).join("[redacted]");
    }
    message = message.replace(/\b(?:https?|socks4a?|socks5h?):\/\/[^\s"<>]+/gi, "[redacted URL]")
      .replace(/\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{20,}\b/g, "[redacted token]")
      .replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 600);
    const unconfirmedId = !result.dcordTaskId && /without returning a task ID/i.test(rawMessage);
    const final = !result.taskPending && !result.transportUncertain && !unconfirmedId && result.status !== "queued";
    const alreadyMember = final && (result.alreadyMember === true || /already.{0,20}(member|guild|server)|(?:member|guild|server).{0,20}already/i.test(rawMessage));
    const providerBlocked = result.providerBlocked || (!result.dcordTaskId && [401, 403, 429, 503].includes(Number(result.httpStatus)));
    return { ...result, boostMessage: message, alreadyMember, providerBlocked: Boolean(providerBlocked),
      ...(unconfirmedId ? { status: "verifying", transportUncertain: true } : {}),
      ...(alreadyMember ? { success: true, joinStatus: "joined" } : {}),
      ...(final && result.dcordTaskId && /invalid.{0,10}token|token.{0,10}invalid/i.test(rawMessage) ? { providerStatus: "invalid" } : {}) };
  } };
}
