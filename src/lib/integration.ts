import type { BoostStock, BoostTokenStockInput, BoostTokenStockSnapshot, CommunityDeliveryTransferPreview, CreateOrderPayload, CreateOrderResponse, OrderProvider, OrderStatusResponse, ReactionMemberCheckProgress, ReactionWorkspaceSummary, RegularBoostTokenCheck, RotatingBoostAccount } from "../types";
import { isBoostService, isCommunityService } from "./services";

export async function requestJson<T>(path: string, init: RequestInit = {}) {
  let response: Response;
  try {
    response = await fetch(path, {
      cache: "no-store",
      ...init,
    });
  } catch {
    throw new Error("The server could not be reached. Please try again.");
  }

  const text = await response.text();
  let payload: unknown = text;

  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    payload = text;
  }

  if (!response.ok) {
    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    const isHtmlResponse = contentType.includes("text/html") || /^\s*<!doctype html/i.test(text) || /^\s*<html/i.test(text);
    const isGatewayError = [502, 503, 504].includes(response.status);
    const payloadMessage = typeof payload === "object" && payload && "message" in payload
      ? String((payload as { message?: unknown }).message)
      : null;
    const message =
      payloadMessage
        ? payloadMessage
        : isGatewayError || isHtmlResponse
        ? "The server is temporarily unavailable. Please wait a moment and try again."
        : typeof payload === "string"
          ? payload.slice(0, 500)
          : `Request failed with ${response.status}`;
    const requestError = new Error(message) as Error & { status?: number; payload?: unknown };
    requestError.status = response.status;
    requestError.payload = payload;
    throw requestError;
  }

  return payload as T;
}

export function getAdminConfig() {
  return requestJson<{ dcordConfigured: boolean; salta7Configured?: boolean; boostStock: BoostStock }>("/api/admin/config");
}

export type DeliveryTransferSettings = { statuses: string[] };
export function getDeliveryTransferSettings() {
  return requestJson<DeliveryTransferSettings>("/api/settings/delivery-transfer");
}
export function saveDeliveryTransferSettings(settings: DeliveryTransferSettings) {
  return requestJson<DeliveryTransferSettings>("/api/settings/delivery-transfer", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(settings) });
}

export type InviteVerificationBotSettings = {
  botClientId: string | null;
  bots: { clientId: string; name: string }[];
};

export function getInviteVerificationBotSettings() {
  return requestJson<InviteVerificationBotSettings>("/api/settings/invite-verification-bot");
}

export function saveInviteVerificationBotSettings(settings: Pick<InviteVerificationBotSettings, "botClientId">) {
  return requestJson<InviteVerificationBotSettings>("/api/settings/invite-verification-bot", {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(settings)
  });
}

export type AutoReplaceLimits = { members: number; boosts: number };
export type BoostConcurrencySettings = { boosts: number };
export function getBoostConcurrencySettings() {
  return requestJson<BoostConcurrencySettings>("/api/settings/boost-concurrency");
}
export function saveBoostConcurrencySettings(settings: BoostConcurrencySettings) {
  return requestJson<BoostConcurrencySettings>("/api/settings/boost-concurrency", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(settings) });
}
export function getAutoReplaceSettings() {
  return requestJson<AutoReplaceLimits>("/api/settings/auto-replace");
}
export function saveAutoReplaceSettings(limits: AutoReplaceLimits) {
  return requestJson<AutoReplaceLimits>("/api/settings/auto-replace", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(limits) });
}

export function saveSalta7ApiKey(apiKey: string) {
  return requestJson<{ configured: boolean }>("/api/salta7/config", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ apiKey }) });
}
export function clearSalta7ApiKey() {
  return requestJson("/api/salta7/config", { method: "DELETE" });
}
export function checkSalta7Connection() {
  return requestJson<{ connected: boolean; message: string; balance?: number }>("/api/salta7/check", { method: "POST" });
}

export function checkBoostsPanelStatus() {
  return requestJson<{ connected: boolean }>("/api/boostspanel/status");
}

export async function createOrder(payload: CreateOrderPayload) {
  if (isCommunityService(payload.service)) {
    return requestJson<CreateOrderResponse>("/api/community/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
  }
  if (isBoostService(payload.service)) {
    return requestJson<CreateOrderResponse>("/api/dcord/boost-orders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });
  }

  throw new Error("Unsupported order service.");
}

export async function getOrderStatus(uniqid: string, provider: OrderProvider = "community") {
  const prefix = provider === "dcord"
    ? "/api/dcord/boost-orders"
    : "/api/community/orders";
  return requestJson<OrderStatusResponse>(`${prefix}/${encodeURIComponent(uniqid)}/status`);
}

export function restartCommunityOrder(uniqid: string) {
  return requestJson<OrderStatusResponse>(`/api/community/orders/${encodeURIComponent(uniqid)}/restart`, { method: "POST" });
}

async function requestPublicOrderApi<T>(uniqid: string, action: "status" | "delay" | "community-restart" | "community-invite" | "pause" | "resume" | "boost-pause" | "boost-resume" | "reaction-message" | "reaction-cancel" | "transfer-remaining" | "transfer-remaining/preview", init?: RequestInit) {
  const response = await fetch(`/api/public/orders/${encodeURIComponent(uniqid)}/${action}`, {
    cache: "no-store",
    ...init
  });
  const payload = (await response.json().catch(() => ({}))) as { message?: string } & T;

  if (!response.ok) {
    throw new Error(payload.message ?? `Request failed with ${response.status}`);
  }

  return payload;
}

export function getPublicOrderStatus(uniqid: string) {
  return requestPublicOrderApi<OrderStatusResponse>(uniqid, "status");
}

export function leaveAllPublicCommunityOrderMembers(uniqid: string) {
  return requestJson<{ order: OrderStatusResponse; summary: { total: number; left: number; alreadyLeft: number; failed: number } }>(
    `/api/public/orders/${encodeURIComponent(uniqid)}/leave-all`, { method: "POST" }
  );
}

export function updatePublicOrderDelay(uniqid: string, delay: number, speedProfile?: "safe" | "balanced" | "balanced2" | "fast" | "custom") {
  return requestPublicOrderApi<unknown>(uniqid, "delay", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ delay, speedProfile })
  });
}

export function restartPublicCommunityOrder(uniqid: string) {
  return requestPublicOrderApi<OrderStatusResponse>(uniqid, "community-restart", { method: "POST" });
}

export function replacePublicCommunityOrderInvite(uniqid: string, invite: string) {
  return requestPublicOrderApi<OrderStatusResponse>(uniqid, "community-invite", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ invite })
  });
}

export function previewPublicCommunityOrderTransfer(uniqid: string, invite: string) {
  return requestPublicOrderApi<CommunityDeliveryTransferPreview>(uniqid, "transfer-remaining/preview", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ invite })
  });
}

export function transferPublicCommunityOrderMembers(uniqid: string, invite: string, preview: Pick<CommunityDeliveryTransferPreview, 'serverId' | 'amount'>) {
  return requestPublicOrderApi<{ order: OrderStatusResponse; monitorPath: string }>(uniqid, "transfer-remaining", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ invite, expectedServerId: preview.serverId, expectedAmount: preview.amount })
  });
}

export function pausePublicCommunityOrder(uniqid: string) {
  return requestPublicOrderApi<OrderStatusResponse>(uniqid, "pause", { method: "POST" });
}

export function resumePublicCommunityOrder(uniqid: string) {
  return requestPublicOrderApi<OrderStatusResponse>(uniqid, "resume", { method: "POST" });
}

export function pausePublicDcordBoostOrder(uniqid: string) {
  return requestPublicOrderApi<OrderStatusResponse>(uniqid, "boost-pause", { method: "POST" });
}

export function resumePublicDcordBoostOrder(uniqid: string) {
  return requestPublicOrderApi<OrderStatusResponse>(uniqid, "boost-resume", { method: "POST" });
}

export function updatePublicCommunityOrderReactionMessage(uniqid: string, messageLink: string, reactionCount: number, emojis: string[]) {
  return requestPublicOrderApi<OrderStatusResponse>(uniqid, "reaction-message", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messageLink, reactionCount, emojis })
  });
}

export function cancelPublicCommunityOrderReactions(uniqid: string, requestId?: string) {
  return requestPublicOrderApi<{ order: OrderStatusResponse; cancelledCount: number }>(uniqid, "reaction-cancel", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId })
  });
}

export function replaceDcordBoostToken(uniqid: string, resultIndex: number) {
  return requestJson<{ order: OrderStatusResponse; stock: BoostStock }>(
    `/api/dcord/boost-orders/${encodeURIComponent(uniqid)}/replace-token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resultIndex })
    }
  );
}

export function retryDcordBoostToken(uniqid: string, resultIndex: number) {
  return requestJson<OrderStatusResponse>(`/api/dcord/boost-orders/${encodeURIComponent(uniqid)}/retry-token`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resultIndex })
  });
}

export function rejoinDcordBoostOrder(uniqid: string) {
  return requestJson<OrderStatusResponse>(
    `/api/dcord/boost-orders/${encodeURIComponent(uniqid)}/rejoin`,
    { method: "POST" }
  );
}

export function resumeDcordBoostOrder(uniqid: string) {
  return requestJson<OrderStatusResponse>(
    `/api/dcord/boost-orders/${encodeURIComponent(uniqid)}/resume`,
    { method: "POST" }
  );
}

export function pauseDcordBoostOrder(uniqid: string) {
  return requestJson<OrderStatusResponse>(
    `/api/dcord/boost-orders/${encodeURIComponent(uniqid)}/pause`,
    { method: "POST" }
  );
}

export function cancelDcordBoostOrder(uniqid: string) {
  return requestJson<OrderStatusResponse>(
    `/api/dcord/boost-orders/${encodeURIComponent(uniqid)}/cancel`,
    { method: "POST" }
  );
}

export function cancelCommunityOrder(uniqid: string) {
  return requestJson<OrderStatusResponse>(
    `/api/community/orders/${encodeURIComponent(uniqid)}/cancel`,
    { method: "POST" }
  );
}

export function pauseCommunityOrder(uniqid: string) {
  return requestJson<OrderStatusResponse>(
    `/api/community/orders/${encodeURIComponent(uniqid)}/pause`,
    { method: "POST" }
  );
}

export function resumeCommunityOrder(uniqid: string) {
  return requestJson<OrderStatusResponse>(
    `/api/community/orders/${encodeURIComponent(uniqid)}/resume`,
    { method: "POST" }
  );
}

export function replaceCommunityOrderInvite(uniqid: string, invite: string) {
  return requestJson<OrderStatusResponse>(`/api/community/orders/${encodeURIComponent(uniqid)}/invite`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ invite })
  });
}

export function replaceCommunityMember(uniqid: string, resultIndex: number) {
  return requestJson<OrderStatusResponse>(
    `/api/community/orders/${encodeURIComponent(uniqid)}/replace-member`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resultIndex })
    }
  );
}

export function replaceAllCommunityMembers(uniqid: string) {
  return requestJson<OrderStatusResponse>(
    `/api/community/orders/${encodeURIComponent(uniqid)}/replace-all`,
    { method: "POST" }
  );
}

export function retryFailedCommunityMembers(uniqid: string) {
  return requestJson<OrderStatusResponse>(
    `/api/community/orders/${encodeURIComponent(uniqid)}/retry-failed`,
    { method: "POST" }
  );
}

export type CommunityMemberCheckResult = {
  order: OrderStatusResponse;
  summary: {
    checked: number;
    active: number;
    inactive: number;
    unknown: number;
    onliner: { live: number; offline: number; skipped: number };
    checkedAt: string;
  };
};

export type CommunityMemberCheckProgress = {
  active: boolean;
  total: number;
  checked: number;
  stage: "idle" | "starting" | "onliner" | "members" | "saving" | "complete" | "failed";
  message?: string;
};

export function checkCommunityOrderMembers(uniqid: string) {
  return requestJson<CommunityMemberCheckResult>(
    `/api/community/orders/${encodeURIComponent(uniqid)}/check-members`,
    { method: "POST" }
  );
}

export function leaveAllCommunityOrderMembers(uniqid: string, expiredOnly = false) {
  return requestJson<{
    order: OrderStatusResponse;
    summary: { total: number; left: number; alreadyLeft: number; failed: number; scheduled?: number };
  }>(
    `/api/community/orders/${encodeURIComponent(uniqid)}/leave-all${expiredOnly ? "?expiredOnly=true" : ""}`,
    { method: "POST" }
  );
}

export function getCommunityOrderMemberCheckProgress(uniqid: string) {
  return requestJson<CommunityMemberCheckProgress>(
    `/api/community/orders/${encodeURIComponent(uniqid)}/check-members/progress`
  );
}

export function checkPublicCommunityOrderMembers(uniqid: string) {
  return requestJson<CommunityMemberCheckResult>(
    `/api/public/orders/${encodeURIComponent(uniqid)}/check-members`,
    { method: "POST" }
  );
}

export function getPublicCommunityOrderMemberCheckProgress(uniqid: string) {
  return requestJson<CommunityMemberCheckProgress>(
    `/api/public/orders/${encodeURIComponent(uniqid)}/check-members/progress`
  );
}

export interface CommunityAvailabilityBreakdown {
  stockReady: number;
  previouslyDelivered: number;
  activeForServer: number;
  serverLimit: number;
}

export interface AvailabilityResponse {
  available: number;
  maximum: number;
  breakdown?: CommunityAvailabilityBreakdown;
}

export async function checkAvailableAmount(service: string, id: string, duration = 1, categoryId?: string, joinMethod?: "create_invite" | "experimental_join" | "directly", resolvedGuildId?: string, boostStockPool = "regular", rotatingDurationDays?: number, directJoinProvider?: "dcord" | "salta7"): Promise<AvailabilityResponse> {
  if (isCommunityService(service)) {
    return requestJson<AvailabilityResponse>(
      `/api/community/availability?invite=${encodeURIComponent(id)}&service=${encodeURIComponent(service)}${categoryId ? `&categoryId=${encodeURIComponent(categoryId)}` : ""}${joinMethod ? `&joinMethod=${encodeURIComponent(joinMethod)}` : ""}${resolvedGuildId ? `&guildId=${encodeURIComponent(resolvedGuildId)}` : ""}${joinMethod === "directly" && directJoinProvider ? `&directJoinProvider=${encodeURIComponent(directJoinProvider)}` : ""}`
    );
  }
  if (isBoostService(service)) {
    return requestJson<AvailabilityResponse>(
      `/api/dcord/boost-stock?duration=${encodeURIComponent(duration)}&pool=${encodeURIComponent(boostStockPool)}${boostStockPool === "rotating" && rotatingDurationDays !== undefined ? `&rotatingDurationDays=${encodeURIComponent(rotatingDurationDays)}` : ""}`
    );
  }

  throw new Error("Unsupported order service.");
}

export async function updateOrderDelay(
  uniqid: string,
  delay: number,
  provider: OrderProvider = "community",
  speedProfile?: "safe" | "balanced" | "balanced2" | "fast" | "custom"
) {
  if (provider !== "community") throw new Error("Delay updates are only supported for Members orders.");
  const prefix = "/api/community/orders";
  return requestJson<unknown>(`${prefix}/${encodeURIComponent(uniqid)}/delay`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ delay, ...(speedProfile ? { speedProfile } : {}) })
  });
}

export function extendCommunityOrderSupport(uniqid: string, months: number) {
  return requestJson<OrderStatusResponse>(`/api/community/orders/${encodeURIComponent(uniqid)}/extend`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ months })
  });
}

export function updateCommunityOrderReactionMessage(uniqid: string, messageLink: string, reactionCount: number, emojis: string[], options: { customerAllowance?: boolean } = {}) {
  return requestJson<OrderStatusResponse>(`/api/community/orders/${encodeURIComponent(uniqid)}/reaction-message`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messageLink, reactionCount, emojis, ...options })
  });
}

export function cancelCommunityOrderReactions(uniqid: string, options: { requestId?: string; customerAllowance?: boolean } = {}) {
  return requestJson<{ order: OrderStatusResponse; cancelledCount: number }>(`/api/community/orders/${encodeURIComponent(uniqid)}/reaction-cancel`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(options)
  });
}

export function updateCommunityOrderReactionLimit(uniqid: string, reactionLimit: number, options: { customerAllowance?: boolean; enabled?: boolean } = {}) {
  return requestJson<OrderStatusResponse>(`/api/community/orders/${encodeURIComponent(uniqid)}/reaction-limit`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reactionLimit, ...options })
  });
}

export function getOrderReactionOverviews(ids: string[]) {
  return requestJson<Array<{ uniqid: string; customerReactions: import("../types").OrderReactionOverview }>>("/api/orders/reactions", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids })
  });
}

export function inspectReactionWorkspace(messageLink: string) {
  return requestJson<ReactionWorkspaceSummary>(`/api/reactions/inspect?messageLink=${encodeURIComponent(messageLink)}`);
}

export function checkReactionWorkspaceMembers(messageLink: string, checkCount: number) {
  return requestJson<ReactionWorkspaceSummary>("/api/reactions/check-members", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messageLink, checkCount })
  });
}

export function getReactionWorkspaceMemberCheckProgress(messageLink: string) {
  return requestJson<ReactionMemberCheckProgress>(`/api/reactions/check-progress?messageLink=${encodeURIComponent(messageLink)}`);
}

export function createReactionWorkspaceRequest(messageLink: string, reactionCount: number, emojis: string[]) {
  return requestJson<ReactionWorkspaceSummary>("/api/reactions/requests", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messageLink, reactionCount, emojis })
  });
}

export function cancelReactionWorkspaceRequest(requestId: string) {
  return requestJson<{ cancelledCount: number }>(`/api/reactions/requests/${encodeURIComponent(requestId)}/cancel`, { method: "POST" });
}

export function saveDcordApiKey(apiKey: string) {
  return requestJson<{ configured: true }>("/api/dcord/config", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ apiKey })
  });
}

export async function clearDcordApiKey() {
  const response = await fetch("/api/dcord/config", { method: "DELETE", cache: "no-store" });
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { message?: string };
    throw new Error(payload.message ?? `Request failed with ${response.status}`);
  }
}

export function checkDcordConnection() {
  return requestJson<{ connected: boolean; status: string; message: string; balance?: number; httpStatus?: number }>("/api/dcord/check", {
    method: "POST"
  });
}

export function getDcordProxies() {
  return requestJson<{ proxies: string[]; count: number }>("/api/dcord/proxies");
}

export function saveDcordProxies(proxies: string[]) {
  return requestJson<{ proxies: string[]; count: number }>("/api/dcord/proxies", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ proxies })
  });
}

export async function clearDcordProxies() {
  const response = await fetch("/api/dcord/proxies", { method: "DELETE", cache: "no-store" });
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { message?: string };
    throw new Error(payload.message ?? `Request failed with ${response.status}`);
  }
}

export function saveBoostStock(stock: BoostTokenStockInput) {
  return requestJson<{ stock: BoostStock }>("/api/dcord/boost-stock", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(stock)
  });
}

export function getBoostStockTokens() {
  return requestJson<BoostTokenStockSnapshot>("/api/dcord/boost-stock?includeTokens=true");
}

export function getBoostStockTokenChecks(signal?: AbortSignal) {
  return requestJson<{ checks: RegularBoostTokenCheck[] }>("/api/dcord/boost-stock/check-tokens", { signal });
}

export function checkBoostStockTokens(duration: 1 | 3, tokens: string[]) {
  return requestJson<{ queued: boolean; submitted: number; skipped: number }>("/api/dcord/boost-stock/check-tokens", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ duration, tokens })
  });
}

export function getRotatingBoostStock() {
  return requestJson<{ accounts: RotatingBoostAccount[] }>("/api/dcord/rotating-stock");
}

export function checkRotatingBoostToken(id: string) {
  return requestJson<{ queued: boolean }>(`/api/dcord/rotating-stock/${encodeURIComponent(id)}/check-token`, { method: "POST" });
}

export function checkRotatingBoostTokens(ids: string[]) {
  return requestJson<{ queued: boolean; submitted: number; skipped: number }>("/api/dcord/rotating-stock/check-tokens", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids })
  });
}

export function removeRotatingBoostAccounts(ids: string[]) {
  return requestJson<{ removed: number; ids: string[] }>("/api/dcord/rotating-stock/delete", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids })
  });
}

export function removeRotatingBoostAccount(id: string) {
  return requestJson<{ removed: boolean }>(`/api/dcord/rotating-stock/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function moveBoostStockToRotating(count: number, duration: 1 | 3 = 3) {
  return requestJson<{ accounts: RotatingBoostAccount[]; stock: BoostStock }>("/api/dcord/rotating-stock/move", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ count, duration })
  });
}

export function deleteBoostStockTokens(payload: { duration: 1 | 3; tokens: string[] }) {
  return requestJson<BoostTokenStockSnapshot>("/api/dcord/boost-stock/delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
}

export function shuffleBoostStockTokens(payload: { duration: 1 | 3; tokens: string[] }) {
  return requestJson<BoostTokenStockSnapshot & { shuffled: number }>("/api/dcord/boost-stock/shuffle", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
}

export function markBoostStockTokensUsed(payload: { duration: 1 | 3; tokens: string[] }) {
  return requestJson<BoostTokenStockSnapshot>("/api/dcord/boost-stock/mark-used", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
}

export function returnUsedBoostToken(ids: string | string[]) {
  return requestJson<BoostTokenStockSnapshot>("/api/dcord/boost-stock/return-used", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids: Array.isArray(ids) ? ids : [ids] })
  });
}

export function deleteUsedBoostTokens(ids: string[]) {
  return requestJson<BoostTokenStockSnapshot>("/api/dcord/boost-stock/delete-used", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids })
  });
}
