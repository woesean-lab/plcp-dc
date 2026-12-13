const maxHtmlSampleBytes = 32 * 1024;
const cloudflareErrorCodes = new Set([1006, 1007, 1008, 1015, 1106]);

async function readHtmlSample(body) {
  if (!body) return { sample: "", complete: true };

  const reader = body.getReader();
  const decoder = new TextDecoder();
  let remaining = maxHtmlSampleBytes;
  let sample = "";
  try {
    while (remaining > 0) {
      const { value, done } = await reader.read();
      if (done) return { sample: sample + decoder.decode(), complete: true };

      const bytes = value.subarray(0, remaining);
      sample += decoder.decode(bytes, { stream: true });
      remaining -= bytes.length;
    }
    return { sample: sample + decoder.decode(), complete: false };
  } finally {
    if (remaining === 0) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function findCloudflareHtmlErrorCode(sample) {
  const markup = sample.replace(/<!--[\s\S]*?(?:-->|$)|<(script|style)(?=[\s/>])[^>]*(?:>|$)[\s\S]*?(?:<\/\1\s*>|$)/gi, " ");
  const errorCodeClass = /<\w+\b[^>]{0,300}\sclass\s*=\s*(["'])(?:[^"'<>]*\s)?cf-error-code(?:\s[^"'<>]*)?\1[^>]{0,300}>\s*(?:error(?:\s+code)?\s*:?\s*)?(\d{4})\s*<\//i;
  const classCode = Number(errorCodeClass.exec(markup)?.[2]);
  if (cloudflareErrorCodes.has(classCode)) return classCode;

  // Cloudflare also renders a translated Error label followed by the numeric code.
  if (!/<\w+\b[^>]{0,300}\sid\s*=\s*["']cf-error-details["']/i.test(markup)) return undefined;
  const translatedLabel = /<span\b[^>]{0,300}\sdata-translate\s*=\s*["']error["'][^>]{0,300}>\s*error\s*<\/span>\s*(?:<span\b[^>]{0,300}>\s*)?(\d{4})(?=\s*<)/i;
  const translatedCode = Number(translatedLabel.exec(markup)?.[1]);
  return cloudflareErrorCodes.has(translatedCode) ? translatedCode : undefined;
}

export async function readDiscordInviteErrorBody(response) {
  const contentType = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "text/html" && contentType !== "application/xhtml+xml") {
    try {
      return { payload: await response.json(), nonJsonResponse: false };
    } catch {
      return { payload: {}, nonJsonResponse: true };
    }
  }

  let body;
  try {
    body = await readHtmlSample(response.body);
  } catch {
    return { payload: {}, nonJsonResponse: true };
  }

  if (body.complete) {
    try {
      return { payload: JSON.parse(body.sample), nonJsonResponse: false };
    } catch {
      // A proxy can label a structured Discord response as HTML.
    }
  }

  const code = findCloudflareHtmlErrorCode(body.sample);
  return { payload: {}, nonJsonResponse: true, ...(code ? { cloudflareHtmlErrorCode: code } : {}) };
}
