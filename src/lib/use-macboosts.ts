import { useCallback, useEffect, useRef, useState } from "react";
import { getMacBoostsDelivery, getMacBoostsStock, submitMacBoostsDelivery, type MacBoostsAcknowledgements, type MacBoostsInput, type MacBoostsReceipt, type MacBoostsStock } from "./macboosts";
import { extractDiscordInviteCode } from "./discord";
import type { BoostDeliveryTarget } from "../components/BoostDeliveryResult";

const storageKey = "macboosts:last-request";
function rememberedReceipt() { try { return localStorage.getItem(storageKey); } catch { return null; } }
function remember(id: string | null) {
  try { if (id) localStorage.setItem(storageKey, id); else localStorage.removeItem(storageKey); } catch { /* The current tab still has the receipt ID. */ }
}

export function useMacBoosts(active: boolean) {
  const [stock, setStock] = useState<MacBoostsStock | null>(null);
  const [stockError, setStockError] = useState("");
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  const [requestId, setRequestId] = useState(rememberedReceipt);
  const [receipt, setReceipt] = useState<MacBoostsReceipt | null>(null);
  const [submittedTarget, setSubmittedTarget] = useState<BoostDeliveryTarget>();
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [receiptError, setReceiptError] = useState("");
  const [pollRevision, setPollRevision] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const pending = useRef(false);
  const refreshStock = useCallback(() => { setRevision(current => current + 1); }, []);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    setLoading(true); setStockError("");
    void getMacBoostsStock(controller.signal)
      .then(value => { if (!controller.signal.aborted) setStock(value); })
      .catch(error => { if (!controller.signal.aborted) setStockError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [active, revision]);

  useEffect(() => {
    if (!requestId || !receiptOpen || submitting) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll(id: string) {
      try {
        const value = await getMacBoostsDelivery(id, controller.signal);
        if (controller.signal.aborted) return;
        setReceipt(value); setReceiptError("");
        if (value.status !== "running") return;
      } catch (error) {
        if (controller.signal.aborted) return;
        setReceiptError(error instanceof Error ? error.message : "MacBoosts status could not be checked.");
        if ((error as { status?: number })?.status === 404) return;
      }
      timer = setTimeout(() => void poll(id), 4_000);
    }
    void poll(requestId);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [requestId, receiptOpen, submitting, pollRevision]);

  async function submit(input: MacBoostsInput, acknowledgements: MacBoostsAcknowledgements, details: Pick<BoostDeliveryTarget, "packageLabel" | "guildName" | "guildId">) {
    const previousInput = receipt?.input;
    const originalInvite = extractDiscordInviteCode(input.invite);
    const sameOrder = previousInput?.invite === originalInvite && previousInput?.boostType === input.boostType && previousInput.amount === input.amount;
    if (pending.current) return;
    if ((requestId && !receipt) || receipt?.status === "running" || (receipt?.status === "uncertain" && sameOrder)) {
      setReceiptOpen(true);
      return;
    }
    pending.current = true;
    setSubmitting(true); setReceiptError("");
    const id = crypto.randomUUID();
    const target = { invite: input.invite, amount: input.amount, ...details };
    remember(id);
    try {
      const accepted = await submitMacBoostsDelivery(input, id, acknowledgements);
      if (accepted?.id !== id) throw new Error("The MacBoosts order result could not be confirmed.");
      setRequestId(id); setSubmittedTarget(target); setReceipt(accepted); setReceiptOpen(true);
      refreshStock();
    } catch (reason) {
      const failure = reason as { status?: number; payload?: { code?: string }; message?: string };
      if ([400, 401, 403, 404, 409, 429].includes(failure.status ?? 0) || ["screening_unavailable", "macboosts_stock_unavailable"].includes(failure.payload?.code ?? "")) {
        remember(requestId);
        if (failure.status === 409 || failure.payload?.code === "macboosts_stock_unavailable") refreshStock();
        throw reason;
      }
      setRequestId(id); setSubmittedTarget(target); setReceipt(null); setReceiptOpen(true);
      setReceiptError(failure.message || "The MacBoosts order result could not be confirmed.");
    } finally { pending.current = false; setSubmitting(false); }
  }

  return { stock, stockError, loading, refreshStock, submit, requestId, receipt, submittedTarget, receiptOpen, setReceiptOpen, receiptError,
    recheckReceipt: () => setPollRevision(current => current + 1) };
}
