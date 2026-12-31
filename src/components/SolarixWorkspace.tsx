import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Gem, History } from "lucide-react";
import toast from "react-hot-toast";
import { BotSettingsDialog } from "./BotSettingsDialog";
import { SolarixDeliveryResult } from "./SolarixDeliveryResult";
import { OrderConfirmationDialog } from "./OrderConfirmationDialog";
import { Button } from "./ui/button";
import { SolarixSetupLink } from "./SolarixSettings";
import { getSolarixConfig, getSolarixDelivery, getSolarixStock, submitSolarixDelivery, SOLARIX_PREVIEW_STOCK, SolarixRequestError, type SolarixAcknowledgements, type SolarixConfig, type SolarixInput, type SolarixReceipt, type SolarixStock } from "../lib/solarix-aio";
import "./SettingsWorkspace.css";
import "./SolarixWorkspace.css";

const recoveryKey = "solarix-aio:last-request";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function savedRequest() { try { const value = localStorage.getItem(recoveryKey); return value && uuid.test(value) ? value : null; } catch { return null; } }
function remember(id: string | null) { try { if (id) localStorage.setItem(recoveryKey, id); else localStorage.removeItem(recoveryKey); } catch { /* The mounted workspace still retains the request. */ } }
type Workspace = {
  startOrder: (input: SolarixInput) => void;
  submitOrder: (input: SolarixInput, acknowledgements: SolarixAcknowledgements) => Promise<void>;
  config: SolarixConfig | null; stock: SolarixStock | null; loading: boolean; error: string; refreshStock: () => void;
};
const SolarixContext = createContext<Workspace | null>(null);
export const useSolarix = () => useContext(SolarixContext);
export type SolarixPreviewOutcome = "success" | "success_with_failures" | "partial" | "failed" | "uncertain" | "running";

export function SolarixStockSummary({ stock }: { stock: SolarixStock }) {
  return <div className="solarix-stock-grid" aria-label="SolarixAIO stock">{stock.tiers.map(tier => <dl className="app-panel-soft solarix-stock-tier" key={tier.duration}><dt>{tier.label}</dt><dd><strong>{tier.boosts.toLocaleString("en-US")}</strong><span>boosts available</span></dd><div>{tier.tokens.toLocaleString("en-US")} tokens</div></dl>)}</div>;
}
export function SolarixProvider({ children, preview = false, previewOutcome = "partial" }: { children: ReactNode; preview?: boolean; previewOutcome?: SolarixPreviewOutcome }) {
  const navigate = useNavigate();
  const [orderOpen, setOrderOpen] = useState(false);
  const [confirmation, setConfirmation] = useState<SolarixInput | null>(null);
  const [config, setConfig] = useState<SolarixConfig | null>(null);
  const [stock, setStock] = useState<SolarixStock | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [receiptError, setReceiptError] = useState("");
  const [requestId, setRequestId] = useState<string | null>(() => preview ? null : savedRequest());
  const [receipt, setReceipt] = useState<SolarixReceipt | null>(null);
  const [submittedInput, setSubmittedInput] = useState<SolarixInput | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [revision, setRevision] = useState(0);
  const [stockRequested, setStockRequested] = useState(false);
  const [pollRevision, setPollRevision] = useState(0);
  const pending = useRef(false);
  const mounted = useRef(false);
  const previewTimer = useRef<ReturnType<typeof setTimeout>>();
  const refreshStock = useCallback(() => { setLoading(true); setError(""); setStockRequested(true); setRevision(value => value + 1); }, []);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; clearTimeout(previewTimer.current); }; }, []);
  useEffect(() => {
    if (!stockRequested) return;
    const controller = new AbortController(); setLoading(true); setError("");
    void (async () => {
      try {
        const nextConfig = preview ? { configured: true, slug: "preview", secretSuffix: "DEMO" } : await getSolarixConfig(controller.signal);
        if (controller.signal.aborted) return;
        setConfig(nextConfig);
        if (!nextConfig.configured) { setStock(null); return; }
        const nextStock = preview ? SOLARIX_PREVIEW_STOCK : await getSolarixStock(controller.signal);
        if (!controller.signal.aborted) setStock(nextStock);
      } catch (reason) { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load SolarixAIO stock."); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [stockRequested, preview, revision]);
  useEffect(() => {
    if (preview || !requestId || submitting || (receipt && receipt.status !== "running" && !(receipt.status === "uncertain" && receipt.providerOrderId))) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next = await getSolarixDelivery(requestId!, controller.signal);
        if (controller.signal.aborted) return;
        setReceipt(next); setReceiptError("");
        if (next.status !== "running") { setRevision(value => value + 1); return; }
      } catch (reason) {
        if (controller.signal.aborted) return;
        setReceiptError(reason instanceof Error ? reason.message : "Could not read the saved result.");
        if (reason instanceof SolarixRequestError && reason.status === 404) return;
      }
      if (!controller.signal.aborted) timer = setTimeout(() => void poll(), 2000);
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [preview, requestId, receipt?.status, receipt?.providerOrderId, submitting, pollRevision]);
  function goToCreate() { setOrderOpen(false); if (!preview) navigate("/console?tab=create&boostService=solarix"); }
  const running = submitting || receipt?.status === "running";
  function startOrder(next: SolarixInput) {
    if (pending.current) return;
    if (running || (requestId && !receipt)) { setOrderOpen(true); return; }
    setOrderOpen(false); setConfirmation({ ...next });
  }
  async function submit(nextInput: SolarixInput, acknowledgements: SolarixAcknowledgements) {
    if (pending.current) return;
    if (running || (requestId && !receipt)) { setOrderOpen(true); return; }
    const capacity = stock?.tiers.find(tier => tier.duration === nextInput.duration)?.boosts;
    if (loading || error || !config?.configured || !nextInput.invite.trim() || !Number.isInteger(nextInput.amount) || nextInput.amount < 2 || nextInput.amount % 2 || nextInput.amount > Math.min(1000, capacity ?? 0)) throw new Error("Check the invite, amount and SolarixAIO stock in the order form.");
    pending.current = true; setSubmitting(true); setReceiptError("");
    const nextId = crypto.randomUUID();
    if (!preview) remember(nextId);
    try {
      const initial: SolarixReceipt = preview ? { id: nextId, input: nextInput, status: "running", startedAt: new Date().toISOString(), message: "Waiting for SolarixAIO to return the delivery result." } : await submitSolarixDelivery(nextInput, nextId, acknowledgements);
      if (!mounted.current) return;
      if (initial?.id !== nextId) throw new Error("The SolarixAIO order result could not be confirmed.");
      setRequestId(nextId); setSubmittedInput(nextInput); setReceipt(initial); setOrderOpen(true);
      if (preview && previewOutcome !== "running") previewTimer.current = setTimeout(() => {
        if (!mounted.current) return;
        setReceipt({ ...initial, status: previewOutcome === "uncertain" ? "uncertain" : previewOutcome === "failed" ? "failed" : "completed", finishedAt: new Date().toISOString(), message: previewOutcome === "uncertain" ? "SolarixAIO did not confirm the result. Check its panel before placing another order." : previewOutcome === "failed" ? "SolarixAIO rejected the invite or available stock." : "SolarixAIO returned the delivery result.", ...(previewOutcome === "success" || previewOutcome === "success_with_failures" || previewOutcome === "partial" ? { result: { orderId: "solarix-preview-123", guildName: "Sample server", guildId: "123456789012345678", boosted: previewOutcome !== "partial" ? nextInput.amount : Math.max(0, nextInput.amount - 2), failed: previewOutcome === "success_with_failures" ? 24 : previewOutcome === "success" ? 0 : 2 } } : {}) });
      }, 2400);
    } catch (reason) {
      if (!mounted.current) return;
      if (reason instanceof SolarixRequestError && ([400, 401, 403, 404, 409, 429].includes(reason.status ?? 0) || ["screening_unavailable", "solarix_stock_unavailable"].includes(reason.code ?? ""))) {
        if (!preview) remember(requestId);
        if (reason.status === 409 || reason.code === "solarix_stock_unavailable") refreshStock();
        throw reason;
      }
      setRequestId(nextId); setSubmittedInput(nextInput); setReceipt(null); setOrderOpen(true);
      setReceiptError(reason instanceof Error ? reason.message : "Could not confirm the submission. Check the saved result.");
    } finally { pending.current = false; if (mounted.current) setSubmitting(false); }
  }
  function newOrder() { if (running) return; setReceipt(null); setSubmittedInput(null); setRequestId(null); setReceiptError(""); if (!preview) remember(null); goToCreate(); }
  return <SolarixContext.Provider value={{ startOrder, submitOrder: submit, config, stock, loading, error, refreshStock }}>{children}
    {confirmation ? <OrderConfirmationDialog service="SolarixAIO · Boosts" amount={confirmation.amount} invite={confirmation.invite} description="Sends this boost order to SolarixAIO using its available stock." onClose={() => setConfirmation(null)} onConfirm={() => { const input = confirmation; setConfirmation(null); void submit(input, {}).catch(error => toast.error(error.message)); }}><div className="order-confirm-meta"><span><History className="h-3.5 w-3.5" />{confirmation.duration === "3m" ? "3 months" : "1 month"}</span><span><Gem className="h-3.5 w-3.5" />{confirmation.amount} boosts</span></div></OrderConfirmationDialog> : null}
    {orderOpen ? <BotSettingsDialog title="SolarixAIO · Delivery" onClose={() => setOrderOpen(false)}>
      <div className="settings-card-body solarix-body">
        {config && !config.configured ? <div className="stock-empty-state"><Gem className="h-5 w-5" /><strong>Connect SolarixAIO</strong><span>Add your integration slug and secret in Settings.</span><SolarixSetupLink onClick={() => setOrderOpen(false)} /></div> : null}
        {error ? <div className="settings-load-error app-panel-soft" role="alert"><span>{error}</span><Button type="button" size="xs" variant="secondary" disabled={loading} onClick={() => setRevision(value => value + 1)}>Retry</Button></div> : null}
        {requestId ? <SolarixDeliveryResult key={requestId} receipt={receipt} requestId={requestId} submittedInput={submittedInput} error={receiptError} /> : null}
        {receiptError ? <div className="settings-load-error app-panel-soft" role="alert"><span>{receiptError}</span>{requestId ? <Button type="button" variant="secondary" size="xs" disabled={submitting} onClick={() => setPollRevision(value => value + 1)}>Check result</Button> : null}</div> : null}
      </div>
      <footer className="settings-card-footer"><Button type="button" variant="secondary" size="sm" onClick={() => setOrderOpen(false)}>Close</Button><div>
        {!receiptError && receipt?.status === "uncertain" && receipt.providerOrderId ? <Button type="button" variant="secondary" size="sm" onClick={() => setPollRevision(value => value + 1)}>Check result</Button> : null}
        {!running ? <Button type="button" variant="secondary" size="sm" onClick={newOrder}>Back to order form</Button> : null}
      </div></footer>
    </BotSettingsDialog> : null}
  </SolarixContext.Provider>;
}
