import type { MacBoostsType } from "../../shared/macboosts.mjs";
import type { CreateOrderPayload } from "../types";
import { requestJson } from "./integration";

export type MacBoostsProduct = { id: MacBoostsType; label: string; stockBoosts: number; pricePerBoost: number };
export type MacBoostsStock = { configured: false; products: [] } | {
  configured: true; products: MacBoostsProduct[]; checkedAt: string; balanceUsd: number; blocked: boolean; allowOddQuantity: boolean;
};
export type MacBoostsInput = { invite: string; amount: number; boostType: MacBoostsType; pricePerBoost: number };
export type MacBoostsAcknowledgements = Pick<CreateOrderPayload, "allowAgeRestricted" | "allowMembershipScreening">;
export type MacBoostsReceipt = {
  id: string; input: MacBoostsInput; itemLabel: string; status: "running" | "completed" | "partial" | "failed" | "uncertain";
  added: number; failed: number; message: string; orderId?: string;
};

const endpoint = "/api/macboosts";
const json = { "Content-Type": "application/json" };
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 6 });
export const formatMacBoostsPrice = (value: number) => usd.format(value);
export const getMacBoostsConfig = (signal?: AbortSignal) => requestJson<{ configured: boolean }>(`${endpoint}/config`, { signal });
export const saveMacBoostsConfig = (apiKey: string) => requestJson<{ configured: boolean }>(`${endpoint}/config`, {
  method: "PUT", headers: json, body: JSON.stringify({ apiKey })
});
export const removeMacBoostsConfig = () => requestJson<void>(`${endpoint}/config`, { method: "DELETE" });
export const getMacBoostsStock = (signal?: AbortSignal) => requestJson<MacBoostsStock>(`${endpoint}/stock`, { signal });
export const getMacBoostsDelivery = (id: string, signal: AbortSignal) => requestJson<MacBoostsReceipt>(`${endpoint}/deliveries/${encodeURIComponent(id)}`, { signal });
export const submitMacBoostsDelivery = (input: MacBoostsInput, requestId: string, acknowledgements: MacBoostsAcknowledgements) => requestJson<MacBoostsReceipt>(`${endpoint}/deliveries`, {
  method: "POST", headers: json, body: JSON.stringify({ ...input, requestId, ...acknowledgements }), signal: AbortSignal.timeout(60_000)
});
