export type RocketInput = { invite: string; amount: number; duration: 1 | 3 };
export type RocketFailureDiagnostics = {
  stage: string; httpStatus: number; discordCode: number | null; discordMessage: string | null;
  errorFields: string[]; verificationRequired: boolean; verificationFields: string[];
  nonJsonResponse: boolean; requestReference: string | null;
};
export type RocketResult = { account: number; state: "joined" | "already_member" | "application_submitted" | "failed" | "uncertain"; message: string; diagnostics?: RocketFailureDiagnostics };
export type RocketRun = {
  id: string; input: RocketInput; status: "running" | "completed" | "failed" | "uncertain";
  guildId?: string; guildName?: string; startedAt: string; updatedAt: string; finishedAt?: string;
  results: RocketResult[]; message: string;
};
export class RocketRequestError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
async function request(path: string, init: RequestInit): Promise<RocketRun> {
  const response = await fetch(path, { ...init, cache: "no-store" });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new RocketRequestError(payload.message || "Rocket could not be reached.", response.status);
  return payload;
}
export const startRocketJoin = (input: RocketInput, requestId: string) => request("/api/rocket/joins", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...input, requestId })
});
export const getRocketJoin = (id: string, signal?: AbortSignal) => request(`/api/rocket/joins/${encodeURIComponent(id)}`, { signal });
