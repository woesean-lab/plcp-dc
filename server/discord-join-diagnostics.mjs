// Diagnostics never refresh credentials or attempt another join.
const oauthJoinCheckPassed = "OAuth check passed: user, application and guilds.join match. The join rejection remains unexplained by OAuth checks.";

export function oauthJoinDiagnosis(result, userId, applicationId) {
  if (!result?.response?.ok) {
    return result?.response?.status === 401
      ? "OAuth check: access token rejected (HTTP 401); re-authorization is required."
      : `OAuth check inconclusive (HTTP ${Number(result?.response?.status) || "unknown"}).`;
  }
  const problems = [];
  if (String(result.payload?.user?.id ?? "") !== String(userId)) problems.push("user ID mismatch");
  const actualApp = String(result.payload?.application?.id ?? "");
  if (!actualApp) problems.push("application ID missing");
  else if (actualApp !== String(applicationId)) problems.push("application ID mismatch");
  if (!Array.isArray(result.payload?.scopes) || !result.payload.scopes.includes("guilds.join")) problems.push("guilds.join scope missing");
  return problems.length
    ? `OAuth check: ${problems.join("; ")}.`
    : oauthJoinCheckPassed;
}

export async function diagnoseGuildJoinFailure(result, { request, userId, applicationId, accessToken, botToken }) {
  if (![400, 401, 403].includes(result.response.status)) return result;
  let diagnosis;
  try {
    diagnosis = oauthJoinDiagnosis(await request("oauth2/@me", {
      headers: { Authorization: `Bearer ${accessToken}` }
    }), userId, applicationId);
  } catch {
    diagnosis = "OAuth check inconclusive: Discord could not be reached.";
  }
  const diagnosed = { ...result, joinDiagnosis: diagnosis, diagnosticSecrets: [accessToken, botToken] };
  const evidence = discordFailureEvidence(diagnosed);
  const genericRejection = !evidence.discordMessage || /^(?:400:\s*)?bad request\.?$/i.test(evidence.discordMessage);
  return {
    ...diagnosed,
    unexplainedJoinFailure: evidence.httpStatus === 400 && diagnosis === oauthJoinCheckPassed && genericRejection
      && !evidence.discordCode && !evidence.errorFields.length && !evidence.verificationRequired
  };
}

export function discordFailureEvidence(result) {
  const secrets = [...(result?.diagnosticSecrets || []), result?.payload?.captcha_sitekey,
    result?.payload?.captcha_rqdata, result?.payload?.captcha_rqtoken]
    .filter(value => typeof value === "string" && value)
    .flatMap(value => [value, encodeURIComponent(value)])
    .sort((a, b) => b.length - a.length);
  const clean = value => {
    let text = String(value ?? "");
    for (const secret of secrets) text = text.split(secret).join("[redacted]");
    return text.replace(/(?:Bearer|Bot)\s+[^\s,;"<>]+/gi, "[redacted authorization]")
      .replace(/\b(?:https?|socks4a?|socks5h?):\/\/[^\s"<>]+/gi, "[redacted URL]")
      .replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);
  };
  const status = Number(result?.response?.status ?? 0);
  const code = Number(result?.payload?.code ?? 0);
  const verificationRequired = Boolean(result?.payload?.captcha_sitekey)
    || (Array.isArray(result?.payload?.captcha_key) && result.payload.captcha_key.length > 0)
    || (typeof result?.payload?.captcha_key === "string" && result.payload.captcha_key.trim().length > 0);
  // Record field names only. Challenge tokens/data, headers and raw bodies must
  // never enter saved run diagnostics or the admin response.
  const verificationFields = ["captcha_sitekey", "captcha_key", "captcha_service"]
    .filter(key => Object.hasOwn(result?.payload ?? {}, key));
  const fields = [];
  const visit = (node, path = "", depth = 0) => {
    if (!node || typeof node !== "object" || depth > 6 || fields.length >= 5) return;
    if (Array.isArray(node._errors)) {
      for (const error of node._errors.slice(0, 5 - fields.length)) {
        // Error codes and paths identify the failed field; never echo field values.
        fields.push(`${clean(path) || "request"}: ${clean(error?.code) || "invalid field"}`);
      }
    }
    for (const [key, child] of Object.entries(node)) {
      if (key !== "_errors") visit(child, path ? `${path}.${key}` : key, depth + 1);
    }
  };
  visit(result?.payload?.errors);
  const ray = clean(result?.response?.headers?.get?.("cf-ray")
    ?? result?.response?.headers?.["cf-ray"] ?? result?.response?.headers?.["CF-Ray"]);
  return {
    httpStatus: status,
    discordCode: code || null,
    discordMessage: typeof result?.payload?.message === "string" ? clean(result.payload.message) : null,
    errorFields: fields,
    verificationRequired,
    verificationFields,
    nonJsonResponse: result?.nonJsonResponse === true,
    requestReference: /^[a-zA-Z0-9-]{1,80}$/.test(ray) ? ray : null
  };
}

export function discordFailureDetails(label, result) {
  const evidence = discordFailureEvidence(result);
  const { httpStatus: status, discordCode: code } = evidence;
  const message = evidence.verificationRequired ? "Discord requires CAPTCHA verification for this account or network."
    : evidence.discordMessage || "Discord rejected the request.";
  const context = [];
  if (evidence.errorFields.length) context.push(`Fields: ${evidence.errorFields.join("; ")}`);
  if (evidence.nonJsonResponse) context.push("Discord returned a non-JSON response; no structured error code was available.");
  if (evidence.requestReference) context.push(`Request reference: ${evidence.requestReference}`);
  if (result?.joinDiagnosis) context.push(result.joinDiagnosis);
  return `${label} failed (HTTP ${status || "unknown"}${code ? `, Discord code ${code}` : ""}): ${message}${context.length ? ` ${context.join(" ")}` : ""}`;
}
