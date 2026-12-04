import type { CommunityJoinMethod } from "../types";

export type BotServerCount = { activeGuildCount?: number | null; activeGuildCountExact?: boolean; serverLimit?: number | null };
export function formatBotServerCount(bot: BotServerCount) {
  if (bot.activeGuildCount == null) return "Server count unavailable";
  return `${bot.activeGuildCountExact ? "" : "≥ "}${bot.activeGuildCount.toLocaleString("en-US")}${bot.serverLimit ? ` / ${bot.serverLimit.toLocaleString("en-US")}` : ""} servers`;
}
export type PoolBot = BotServerCount & { clientId: string; name: string; avatarUrl?: string | null; enabled: boolean; activeOrders: number; pendingMembers: number; processOrders?: number; processMembers?: number; totalOrders: number; deliveredMembers?: number; authorizedAccounts?: number; activeAccounts?: number; expiredAccounts?: number; hasBotToken: boolean; hasClientSecret: boolean; createdAt?: string; updatedAt?: string };
export type BotAuthorizationJob = { id: string; clientId: string; status: string; categoryId: string; total: number; processed: number; succeeded: number; failed: number; details?: string; errors: Array<{ userId: string; message: string }> };
export function getBotAuthorizationJob(clientId: string, signal?: AbortSignal) {
  return fetch(`/api/community/bot-pool/${encodeURIComponent(clientId)}/authorizations`, { credentials: "same-origin", cache: "no-store", signal }).then(parseResponse<BotAuthorizationJob | null>);
}
export function startBotAuthorizationJob(clientId: string, categoryId: string, discordUserIds?: string[]) {
  return fetch(`/api/community/bot-pool/${encodeURIComponent(clientId)}/authorizations`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ categoryId, discordUserIds }) }).then(parseResponse<BotAuthorizationJob>);
}
export function controlBotAuthorizationJob(clientId: string, action: "resume" | "cancel") {
  return fetch(`/api/community/bot-pool/${encodeURIComponent(clientId)}/authorizations/${action}`, { method: "POST", credentials: "same-origin" }).then(parseResponse<BotAuthorizationJob>);
}

export type BotSyncCategory = { id: string; name: string };
export type BotSyncSummary = { categoryId?: string | null; categoryName?: string | null; totalAccounts: number; pending: number; upToDate: number; unavailable: number; missingProxyCount?: number; missingProxyIds?: string[] };
export type BotSyncAccountProxy = { userId: string; proxyUrl: string };
export type BotSyncPauseReason = { userId: string; kind: string; stage: string; transport: string; source?: string; proxyTunnelStatus?: number; httpStatus?: number; code?: string; retryAfterSeconds?: number; recordedAt: string; message: string };
export type BotSyncRoute = { userId: string; mode: "authorization" | "refresh" | "reused" | "unavailable" | "unknown"; transport: "proxy" | "server" | "none"; endpoint: string | null; source: "linked" | "pool" | "server" | "none"; status: "running" | "succeeded" | "failed" | "paused"; updatedAt: string; failure?: BotSyncPauseReason };
export type BotSyncJob = { id: string; clientId: string; legacy?: boolean; stopping?: boolean; estimatedRemainingSeconds?: number | null; categoryId?: string | null; categoryName?: string | null; status: "queued" | "running" | "paused" | "cancelled" | "completed"; total: number; processed: number; succeeded: number; failed: number; details?: string; pauseReason?: BotSyncPauseReason; route?: BotSyncRoute; routes?: BotSyncRoute[]; errors: Array<{ userId: string; message: string }> };
export type BotSyncNotification = BotSyncJob & { botName: string; updatedAt: string };
export function getBotSyncNotifications(signal?: AbortSignal) {
  return fetch("/api/community/bot-sync-jobs", { credentials: "same-origin", cache: "no-store", signal }).then(parseResponse<BotSyncNotification[]>);
}
export function getBotSyncCategories(clientId: string, signal?: AbortSignal) {
  return fetch(`/api/community/bots/${encodeURIComponent(clientId)}/sync/categories`, { credentials: "same-origin", cache: "no-store", signal }).then(parseResponse<BotSyncCategory[]>);
}
export function getBotSyncPreview(clientId: string, signal?: AbortSignal, categoryId?: string) {
  return fetch(`/api/community/bots/${encodeURIComponent(clientId)}/sync/preview${categoryId ? `?categoryId=${encodeURIComponent(categoryId)}` : ""}`, { credentials: "same-origin", cache: "no-store", signal }).then(parseResponse<BotSyncSummary>);
}
export function getBotSyncJob(clientId: string, signal?: AbortSignal) {
  return fetch(`/api/community/bots/${encodeURIComponent(clientId)}/sync`, { credentials: "same-origin", cache: "no-store", signal }).then(parseResponse<BotSyncJob | null>);
}
export function startBotSync(clientId: string, retryFailed = false, categoryId = "") {
  return fetch(`/api/community/bots/${encodeURIComponent(clientId)}/sync`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ retryFailed, categoryId }) }).then(parseResponse<BotSyncJob>);
}
export function saveBotSyncProxies(clientId: string, proxies: BotSyncAccountProxy[], categoryId = "") {
  return fetch(`/api/community/bots/${encodeURIComponent(clientId)}/sync/proxies`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ categoryId, proxies }) }).then(parseResponse<BotSyncSummary>);
}
export function controlBotSync(clientId: string, action: "resume" | "cancel") {
  return fetch(`/api/community/bots/${encodeURIComponent(clientId)}/sync/${action}`, { method: "POST", credentials: "same-origin" }).then(parseResponse<BotSyncJob>);
}
export function getCommunityBotPool(signal?: AbortSignal) {
  return fetch("/api/community/bot-pool", { credentials: "same-origin", cache: "no-store", signal }).then(parseResponse<{ bots: PoolBot[] }>);
}
export type BotOnlinerProfile = {
  clientId: string; accountId: string;
  connectionState: CommunityJoinRecord["onlinerConnectionState"]; lastError: string | null;
};
export function getBotOnlinerProfiles(signal?: AbortSignal) {
  return fetch("/api/community/bots/onliner", { credentials: "same-origin", cache: "no-store", signal })
    .then(parseResponse<{ bots: BotOnlinerProfile[] }>);
}
export function connectBotToOnliner(clientId: string) {
  return fetch(`/api/community/bots/${encodeURIComponent(clientId)}/onliner`, { method: "POST", credentials: "same-origin", cache: "no-store" })
    .then(parseResponse<{ accountId: string; alreadyExisted: boolean; onlinerEnabled: boolean }>);
}
export function disconnectBotFromOnliner(clientId: string) {
  return fetch(`/api/community/bots/${encodeURIComponent(clientId)}/onliner`, { method: "DELETE", credentials: "same-origin", cache: "no-store" })
    .then(parseResponse<{ removed: boolean }>);
}
export function getBotOnlinerProxies(signal?: AbortSignal) {
  return fetch("/api/community/bots/onliner/proxies", { credentials: "same-origin", cache: "no-store", signal })
    .then(parseResponse<{ proxies: string[] }>);
}
export function saveBotOnlinerProxies(proxies: string) {
  return fetch("/api/community/bots/onliner/proxies", { method: "PUT", credentials: "same-origin", cache: "no-store",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ proxies }) }).then(parseResponse<{ proxies: string[] }>);
}
export type BotOrderSettings = { defaultClientId: string; defaultUseForNewOrders: boolean };
export function getBotOrderSettings(signal?: AbortSignal) {
  return fetch("/api/community/bots/order-settings", { credentials: "same-origin", cache: "no-store", signal }).then(parseResponse<BotOrderSettings>);
}
export function saveBotOrderSetting(clientId: string, useForNewOrders: boolean) {
  return fetch("/api/community/bots/order-settings", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId, useForNewOrders }) }).then(parseResponse<{ clientId: string; useForNewOrders: boolean }>);
}
export function saveCommunityPoolBot(input: { name: string; botToken: string; clientSecret: string }, clientId?: string) {
  return fetch(`/api/community/bot-pool${clientId ? `/${encodeURIComponent(clientId)}` : ""}`, { method: clientId ? "PUT" : "POST", credentials: "same-origin", cache: "no-store",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(input)
  }).then(parseResponse<{ bots: PoolBot[] }>);
}
export function setCommunityPoolBotEnabled(clientId: string, enabled: boolean) {
  return fetch(`/api/community/bot-pool/${encodeURIComponent(clientId)}`, { method: "PATCH", credentials: "same-origin", cache: "no-store",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled })
  }).then(parseResponse<{ bots: PoolBot[] }>);
}

export function inspectCommunityOrderBot(botToken: string, guildId: string, signal?: AbortSignal) {
  return fetch("/api/community/order-bot/inspect", { method: "POST", credentials: "same-origin", cache: "no-store", signal,
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ botToken, guildId })
  }).then(parseResponse<{ clientId: string; botName: string; guildId: string; guildName: string | null; botInGuild: boolean }>);
}

export type CommunityGuild = {
  id: string;
  name: string;
  iconUrl: string | null;
  memberCount: number | null;
};

export type CommunityBot = {
  id: string;
  name: string;
  username: string;
  avatarUrl: string | null;
};

export type CommunityStockType = string;

export type CommunityStockSummary = {
  joined: number;
  authorized: number;
  ready: number;
  alreadyMember: number;
  failed: number;
};

export type CommunityJoinSummary = {
  configured: boolean;
  missing?: string[];
  bot?: CommunityBot;
  guild?: CommunityGuild;
  joined: number;
  authorized?: number;
  ready?: number;
  alreadyMember?: number;
  failed?: number;
  syncing?: boolean;
  syncProgress?: CommunitySyncProgress | null;
  categories?: Record<string, CommunityStockSummary>;
  stockCategories?: CommunityStockCategory[];
};

export type CommunitySyncProgress = {
  syncing: boolean;
  total: number;
  checked: number;
  inactive: number;
  reactivated: number;
  removed: number;
  errors: number;
  startedAt: string | null;
  completedAt: string | null;
  error: string | null;
};

export type CommunityStockCategory = {
  id: string;
  name: string;
  joinMethods: CommunityJoinMethod[];
  isPeriodic: boolean;
  checkReplacementEnabled: boolean;
  reactionUseEnabled: boolean;
  publicLeaveAllEnabled: boolean;
  iconName: string;
  colorKey: CommunityCategoryColorKey;
  createdAt: string;
  updatedAt: string;
  summary: CommunityStockSummary;
};

export type CommunityCategoryColorKey = "violet" | "cyan" | "emerald" | "amber" | "rose" | "black";

export type CommunityStockCategoryInput = {
  name: string;
  joinMethods: CommunityJoinMethod[];
  isPeriodic: boolean;
  checkReplacementEnabled: boolean;
  reactionUseEnabled: boolean;
  publicLeaveAllEnabled: boolean;
  iconName: string;
  colorKey: CommunityCategoryColorKey;
};

export type CommunityJoinRecord = {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  status: "authorized" | "joined" | "already_member" | "failed";
  details: string | null;
  reservedOrderId?: string | null;
  sortPosition: number;
  authorizedAt: string;
  joinedAt: string | null;
  stockType: CommunityStockType;
  onlinerConnected: boolean;
  onlinerAccountId: string | null;
  onlinerConnectionState: "connected" | "connecting" | "reconnecting" | "error" | "disconnected" | null;
  onlinerLastError: string | null;
  onlinerRichPresenceEnabled: boolean | null;
  joinedServerCount: number;
  hasStoredAccountToken: boolean;
};

export type CommunityAdminStatus = CommunityJoinSummary & {
  activeCategoryId?: string | null;
  recent: CommunityJoinRecord[];
};

export type CommunityConfig = {
  deliveredMembers?: number;
  totalOrders?: number;
  activeOrders?: number;
  pendingMembers?: number;
  processOrders?: number;
  processMembers?: number;
  botName?: string | null;
  botAvatarUrl?: string | null;
  authorizedAccounts?: number;
  activeAccounts?: number;
  configured: boolean;
  stored: boolean;
  clientId: string;
  guildId: string;
  hasClientSecret: boolean;
  hasBotToken: boolean;
  guildName?: string;
  activeGuildCount: number | null;
  activeGuildCountExact: boolean;
  botVerified: boolean;
  serverLimit: number | null;
};

export type CommunityConfigInput = {
  clientId: string;
  clientSecret: string;
  botToken: string;
  guildId: string;
};

export type CommunityBotGuild = {
  id: string;
  name: string;
  iconUrl: string | null;
  configured: boolean;
  activeOrderCount: number;
  activeOrderStatuses: Array<{ status: string; count: number }>;
};

export type CommunityGuildLeaveProgress = {
  active: boolean;
  total: number;
  completed: number;
  currentGuilds: Array<{ id: string; name: string }>;
  startedAt: string | null;
  finishedAt: string | null;
};

export type CommunityOAuthImportResult = {
  total: number;
  imported: number;
  failed: number;
  skipped: number;
  errors: Array<{ record: string; message: string }>;
  errorCounts?: Record<string, number>;
  categoryId?: string;
  categoryName?: string;
};

export type CommunityOAuthExportRecord = {
  user_id: string;
  access_token: string;
  refresh_token?: string;
  authed_timestamp: number;
  expires_in: number;
};

export type CommunityAccountAuthorizationResult = {
  categoryId: string;
  categoryName: string;
  member: CommunityJoinRecord;
  onlinerConnected: boolean;
  onlinerAlreadyConnected?: boolean;
};

async function parseResponse<T>(response: Response) {
  const payload = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (!response.ok) throw new Error(payload.message ?? `Request failed with ${response.status}`);
  return payload;
}

export function getCommunityAdminStatus(categoryId?: string, signal?: AbortSignal) {
  const params = categoryId ? `?categoryId=${encodeURIComponent(categoryId)}` : "";
  return fetch(`/api/community/status${params}`, { cache: "no-store", credentials: "same-origin", signal }).then(parseResponse<CommunityAdminStatus>);
}

export function getCommunityCreateStatus(signal?: AbortSignal) {
  return fetch("/api/community/create-status", { cache: "no-store", credentials: "same-origin", signal }).then(parseResponse<CommunityAdminStatus>);
}

export function getCommunityStockOnlinerStates(signal?: AbortSignal) {
  return fetch("/api/community/stock-onliner", { cache: "no-store", credentials: "same-origin", signal }).then(parseResponse<{ accounts: Array<{ id: string; connectionState: CommunityJoinRecord["onlinerConnectionState"]; lastError: string | null; richPresenceEnabled: boolean }> }>);
}

export function syncCommunityAuthorizations(categoryId: string) {
  return fetch(`/api/community/sync?categoryId=${encodeURIComponent(categoryId)}`, {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin"
  }).then(parseResponse<CommunitySyncProgress & { started: boolean }>);
}

export function removeCommunityAuthorization(discordUserId: string) {
  return fetch(`/api/community/members/${encodeURIComponent(discordUserId)}`, {
    method: "DELETE",
    cache: "no-store",
    credentials: "same-origin"
  }).then(parseResponse<{ removed: boolean; username: string; revoked: boolean }>);
}

export function getCommunityMemberAccessToken(discordUserId: string) {
  return fetch(`/api/community/members/${encodeURIComponent(discordUserId)}/access-token`, {
    cache: "no-store",
    credentials: "same-origin"
  }).then(parseResponse<{ accessToken: string; expiresAt: string | null }>);
}

export function getCommunityMemberAccountToken(discordUserId: string) {
  return fetch(`/api/community/members/${encodeURIComponent(discordUserId)}/account-token`, {
    cache: "no-store",
    credentials: "same-origin"
  }).then(parseResponse<{ accountToken: string }>);
}

export async function downloadCommunityMemberTokens(discordUserIds: string[], tokenType: "access" | "account") {
  const response = await fetch("/api/community/members/export-tokens", {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ discordUserIds, tokenType })
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload?.message ?? `Request failed with ${response.status}`);
  }
  return {
    blob: await response.blob(),
    count: Math.max(0, Number.parseInt(response.headers.get("X-Token-Count") ?? "0", 10) || 0),
    skipped: Math.max(0, Number.parseInt(response.headers.get("X-Skipped-Count") ?? "0", 10) || 0)
  };
}

export function connectCommunityMemberToOnliner(discordUserId: string, richPresenceEnabled: boolean) {
  return fetch(`/api/community/members/${encodeURIComponent(discordUserId)}/onliner`, {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ richPresenceEnabled })
  }).then(parseResponse<{ connected: boolean; accountId: string; alreadyExisted: boolean }>);
}

export function updateCommunityMemberRichPresence(discordUserId: string, richPresenceEnabled: boolean) {
  return fetch(`/api/community/members/${encodeURIComponent(discordUserId)}/onliner/rich-presence`, {
    method: "PATCH",
    cache: "no-store",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ richPresenceEnabled })
  }).then(parseResponse<{ updated: boolean; enabled: boolean; appliedLive: boolean }>);
}

export function disconnectCommunityMemberFromOnliner(discordUserId: string) {
  return fetch(`/api/community/members/${encodeURIComponent(discordUserId)}/onliner`, {
    method: "DELETE",
    cache: "no-store",
    credentials: "same-origin"
  }).then(parseResponse<{ removed: boolean; removedProfiles: number }>);
}

export function disconnectCommunityMembersFromOnliner(ids: string[]) {
  return fetch("/api/community/members/onliner/bulk-disconnect", {
    method: "POST", cache: "no-store", credentials: "same-origin",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids })
  }).then(parseResponse<{ removedMembers: number; removedProfiles: number; skipped: number }>);
}

export function removeCommunityAuthorizations(ids: string[]) {
  return fetch("/api/community/members/bulk-delete", {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids })
  }).then(parseResponse<{ removed: number; skippedReserved: number }>);
}

export function reorderCommunityAuthorizations(ids: string[], categoryId: CommunityStockType, direction: "top" | "up" | "down" | "bottom") {
  return fetch("/api/community/members/reorder", {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids, categoryId, direction })
  }).then(parseResponse<{ moved: number; direction: string }>);
}

export function transferCommunityAuthorizations(ids: string[], sourceCategoryId: CommunityStockType, targetCategoryId: CommunityStockType) {
  return fetch("/api/community/members/transfer", {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids, sourceCategoryId, targetCategoryId })
  }).then(parseResponse<{ moved: number; skippedReserved: number }>);
}

export function getCommunityConfig() {
  return fetch("/api/community/config", { cache: "no-store", credentials: "same-origin" }).then(parseResponse<CommunityConfig>);
}

export function saveCommunityConfig(input: CommunityConfigInput) {
  return fetch("/api/community/config", {
    method: "PUT",
    cache: "no-store",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  }).then(parseResponse<CommunityConfig>);
}

export async function clearCommunityConfig() {
  const response = await fetch("/api/community/config", {
    method: "DELETE",
    cache: "no-store",
    credentials: "same-origin"
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { message?: string };
    throw new Error(payload.message ?? `Request failed with ${response.status}`);
  }
}

export function getCommunityBotGuilds(clientId?: string, signal?: AbortSignal) {
  return fetch(`/api/community/bot/guilds${clientId ? `?clientId=${encodeURIComponent(clientId)}` : ""}`, {
    signal,
    cache: "no-store",
    credentials: "same-origin"
  }).then(parseResponse<{ exact: boolean; guilds: CommunityBotGuild[] }>);
}

export function leaveCommunityBotGuilds(guildIds: string[], clientId?: string) {
  return fetch("/api/community/bot/leave-guilds", {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guildIds, clientId, confirmation: "LEAVE SELECTED" })
  }).then(parseResponse<{
    requested: number;
    left: number;
    alreadyLeft: number;
    failed: number;
    leftGuildIds: string[];
    alreadyLeftGuildIds: string[];
    failedGuildIds: string[];
  }>);
}

export function leaveDiscordUserGuild(accountToken: string, guildId: string) {
  return fetch("/api/discord/user/leave-guild", {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accountToken, guildId })
  }).then(parseResponse<{ left: true; guildId: string; username: string | null } >);
}

export function getCommunityGuildLeaveProgress(clientId?: string) {
  return fetch(`/api/community/bot/leave-progress${clientId ? `?clientId=${encodeURIComponent(clientId)}` : ""}`, {
    cache: "no-store",
    credentials: "same-origin"
  }).then(parseResponse<CommunityGuildLeaveProgress>);
}

export function importCommunityOAuthStock(records: unknown[], categoryId: CommunityStockType, poolBotId?: string) {
  return fetch("/api/community/import-oauth-stock", {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ records, categoryId, poolBotId })
  }).then(parseResponse<CommunityOAuthImportResult>);
}

export function addCommunityAccount(accountToken: string, categoryId: CommunityStockType, onliner?: { connect: boolean; richPresenceEnabled: boolean; authProxy?: string; gatewayBeforeAuth?: boolean }) {
  return fetch(`/api/community/categories/${encodeURIComponent(categoryId)}/accounts`, {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      accountToken,
      connectToOnliner: onliner?.connect === true,
      gatewayBeforeAuth: onliner?.gatewayBeforeAuth !== false,
      richPresenceEnabled: onliner?.richPresenceEnabled !== false,
      authProxy: onliner?.authProxy
    })
  }).then(parseResponse<CommunityAccountAuthorizationResult>);
}

export function exportCommunityOAuthStock(categoryId: CommunityStockType, poolBotId?: string) {
  return fetch(`/api/community/export-oauth-stock?categoryId=${encodeURIComponent(categoryId)}${poolBotId ? `&poolBotId=${encodeURIComponent(poolBotId)}` : ""}`, {
    cache: "no-store",
    credentials: "same-origin"
  }).then(parseResponse<CommunityOAuthExportRecord[]>);
}

export function createCommunityStockCategory(input: CommunityStockCategoryInput) {
  return fetch("/api/community/categories", {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  }).then(parseResponse<unknown>);
}

export function updateCommunityStockCategory(categoryId: string, input: CommunityStockCategoryInput) {
  return fetch(`/api/community/categories/${encodeURIComponent(categoryId)}`, {
    method: "PATCH",
    cache: "no-store",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  }).then(parseResponse<unknown>);
}

export async function deleteCommunityStockCategory(categoryId: string) {
  const response = await fetch(`/api/community/categories/${encodeURIComponent(categoryId)}`, {
    method: "DELETE",
    cache: "no-store",
    credentials: "same-origin"
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { message?: string };
    throw new Error(payload.message ?? `Request failed with ${response.status}`);
  }
}

export type CommunityOrderCategoryTransfer = {
  sourceName: string;
  targetName: string;
  matched: number;
  transferable: number;
  moved: number;
  blocked: { uniqid: string; reason: string }[];
  blockedCount: number;
  previewToken: string;
};

export function transferCommunityOrderCategory(sourceCategoryId: string, targetCategoryId: string, previewToken?: string) {
  return fetch(`/api/community/categories/${encodeURIComponent(sourceCategoryId)}/transfer-orders`, {
    method: "POST", cache: "no-store", credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ targetCategoryId, apply: Boolean(previewToken), previewToken })
  }).then(parseResponse<CommunityOrderCategoryTransfer>);
}
