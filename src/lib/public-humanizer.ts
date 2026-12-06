export type PublicHumanizerPackage = { id: string; name: string; fields: string[]; counts?: Record<string, number> };
export type CustomHumanizerProfile = { displayName: string; bio: string; pronouns: string; hypesquad: string; avatar?: string };
export type PublicBoostToken = { index: number; token: string; provider: string; joinStatus: string; boostStatus: string; slots: number; humanizerState: string | null };
export type PublicHumanizerState = {
  available: boolean; canStart: boolean; canStartAll?: boolean; running: boolean; reason: string | null;
  job: null | { id: string; status: string; total: number; completed: number; succeeded: number; partial: number; failed: number;
    canRetry: boolean; skippedUsername: boolean; updatedAt?: string; tokenIndex?: number | null };
};
export type PublicHumanizerInput = { mode: "package"; packageId: string; jobId: string } | { mode: "custom"; custom: CustomHumanizerProfile; tokenIndex: number; jobId: string } | { mode: "custom-all"; custom: CustomHumanizerProfile; jobId: string } | { retryFailed: true; jobId: string };
async function response<T>(res: Response): Promise<T> {
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.message ?? "Profile customization is temporarily unavailable.");
  return payload as T;
}
export function getPublicHumanizerPackages(uniqid: string, signal?: AbortSignal) {
  return fetch(`/api/public/orders/${encodeURIComponent(uniqid)}/humanizer/packages`, { credentials: "same-origin", cache: "no-store", signal })
    .then(response<{ packages: PublicHumanizerPackage[] }>);
}
export function startPublicHumanizer(uniqid: string, input: PublicHumanizerInput) {
  return fetch(`/api/public/orders/${encodeURIComponent(uniqid)}/humanizer`, { method: "POST", credentials: "same-origin",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) })
    .then(response<import("../types").OrderStatusResponse>);
}
