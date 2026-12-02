import type { TrackedOrder } from "../types";

const STORAGE_KEY = "integration.trackedOrders";

function isSupportedOrder(order: TrackedOrder) {
  return order.provider === "community" || order.provider === "dcord";
}

async function parseResponse<T>(response: Response): Promise<T> {
  if (response.ok) return response.json() as Promise<T>;
  const payload = await response.json().catch(() => ({})) as { message?: string };
  throw new Error(payload.message ?? `Request failed with ${response.status}`);
}

export async function loadTrackedOrders(): Promise<TrackedOrder[]> {
  const orders = await parseResponse<TrackedOrder[]>(await fetch("/api/orders", { credentials: "same-origin", cache: "no-store" }));
  if (orders.length || typeof window === "undefined") return orders;

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const legacyOrders = raw ? (JSON.parse(raw) as TrackedOrder[]) : [];
    const supportedOrders = legacyOrders.filter(isSupportedOrder);
    localStorage.removeItem(STORAGE_KEY);
    if (supportedOrders.length) {
      await saveTrackedOrders(supportedOrders);
      return supportedOrders;
    }
  } catch {
    // Ignore malformed legacy browser data.
  }

  return [];
}

export async function saveTrackedOrders(orders: TrackedOrder[]) {
  const compactOrders = orders.filter(isSupportedOrder).map((order) => ({
    uniqid: order.uniqid,
    provider: order.provider,
    service: order.service,
    serverId: order.serverId,
    serverName: order.serverName,
    serverInvite: order.serverInvite,
    serverMemberCount: order.serverMemberCount,
    amount: order.amount,
    added: order.added,
    delay: order.delay,
    statusDelay: order.statusDelay,
    duration: order.duration,
    boostStockPool: order.boostStockPool,
    rotatingDurationDays: order.rotatingDurationDays,
    useProxy: order.useProxy,
    boostProvider: order.boostProvider,
    concurrency: order.concurrency,
    cost: order.cost,
    botInvite: order.botInvite,
    createdAt: order.createdAt,
    status: order.status,
    details: order.details,
    categoryId: order.categoryId,
    categoryName: order.categoryName,
    categoryAllocations: order.categoryAllocations,
    categoryIsPeriodic: order.categoryIsPeriodic,
    durationMonths: order.durationMonths,
    expiredAt: order.expiredAt,
    membersLeftAt: order.membersLeftAt,
    autoLeaveJob: order.autoLeaveJob,
    isEldoradoSale: order.isEldoradoSale,
    reactionMessageLink: order.reactionMessageLink,
    reactionCapacity: order.reactionCapacity,
    reactionRequests: order.reactionRequests
  }));
  await parseResponse<{ saved: number }>(
    await fetch("/api/orders", {
      method: "PUT",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orders: compactOrders })
    })
  );
}

export async function deleteTrackedOrder(uniqid: string) {
  await parseResponse<{ removed: boolean }>(
    await fetch(`/api/orders/${encodeURIComponent(uniqid)}`, {
      method: "DELETE",
      credentials: "same-origin",
      cache: "no-store"
    })
  );
}
