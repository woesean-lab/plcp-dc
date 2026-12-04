import type { BotSyncAccountProxy } from "./community";

export function parseBotSyncProxyLines(accountIds: readonly string[], input: string): BotSyncAccountProxy[] {
  const lines = input.replace(/^\uFEFF/, "").split(/\r\n?|\n/).map(line => line.trim());
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  if (lines.length > Math.min(accountIds.length, 250)) throw new Error(`Enter at most ${Math.min(accountIds.length, 250)} proxy lines for this batch.`);
  return lines.map((proxyUrl, index) => {
    if (!proxyUrl) throw new Error(`Line ${index + 1} is empty. Fill it so proxies stay matched to the correct accounts.`);
    if (proxyUrl.length > 2000) throw new Error(`Line ${index + 1} is too long. A proxy can contain up to 2000 characters.`);
    return { userId: accountIds[index], proxyUrl };
  });
}
