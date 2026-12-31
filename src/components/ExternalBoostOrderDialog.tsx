import { useEffect, useId, useState, type FormEvent } from "react";
import { BotSettingsDialog } from "./BotSettingsDialog";
import { MacBoostsDeliveryDialog } from "./MacBoostsDeliveryDialog";
import { SolarixDeliveryResult } from "./SolarixDeliveryResult";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { getMacBoostsDelivery, type MacBoostsReceipt } from "../lib/macboosts";
import { getSolarixDelivery, matchSolarixDelivery, type SolarixReceipt } from "../lib/solarix-aio";
import type { ExternalBoostOrder } from "../types";

export type ExternalBoostReceipt =
  | { provider: "solarix"; receipt: SolarixReceipt }
  | { provider: "macboosts"; receipt: MacBoostsReceipt };

export async function readExternalBoostReceipt(order: ExternalBoostOrder, signal: AbortSignal): Promise<ExternalBoostReceipt> {
  const { provider } = order.externalBoost;
  return provider === "solarix"
    ? { provider, receipt: await getSolarixDelivery(order.uniqid, signal) }
    : { provider, receipt: await getMacBoostsDelivery(order.uniqid, signal) };
}

export function ExternalBoostOrderDialog({ order, onClose, onMatched, readReceipt = readExternalBoostReceipt, matchReceipt = matchSolarixDelivery }: {
  order: ExternalBoostOrder; onClose: () => void; readReceipt?: typeof readExternalBoostReceipt;
  onMatched: () => void; matchReceipt?: typeof matchSolarixDelivery;
}) {
  const matchFormId = useId();
  const [result, setResult] = useState<ExternalBoostReceipt | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [matching, setMatching] = useState(false);
  const [savingMatch, setSavingMatch] = useState(false);
  const [orderRef, setOrderRef] = useState("");
  const [providerOrderId, setProviderOrderId] = useState("");
  const [matchError, setMatchError] = useState("");
  const check = () => { setError(""); setRevision((current) => current + 1); };

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const data = await readReceipt(order, AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]));
        if (controller.signal.aborted) return;
        if (data.receipt.id !== order.uniqid) throw new Error("The saved result does not match this order.");
        setResult(data);
        setError("");
        if (data.receipt.status === "running") timer = setTimeout(() => void poll(), 4_000);
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load the saved result.");
      }
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [order, readReceipt, revision]);

  if (order.externalBoost.provider === "macboosts") return <MacBoostsDeliveryDialog
    receipt={result?.provider === "macboosts" ? result.receipt : null}
    error={error} onClose={onClose} onCheck={check} />;

  const receipt = result?.provider === "solarix" ? result.receipt : null;
  const canMatch = receipt?.status === "uncertain" && !receipt.providerOrderId;

  async function submitMatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canMatch || savingMatch) return;
    if (orderRef.trim() !== order.uniqid) {
      setMatchError("The Order Ref from SolarixAIO must match this receipt.");
      return;
    }
    setSavingMatch(true);
    setMatchError("");
    try {
      const matched = await matchReceipt(order.uniqid, { orderRef: orderRef.trim(), providerOrderId: providerOrderId.trim() });
      if (matched.id !== order.uniqid || matched.status !== "completed") throw new Error("The saved result could not be matched.");
      setResult({ provider: "solarix", receipt: matched });
      setMatching(false);
      setError("");
      onMatched();
    } catch (reason) {
      setMatchError(reason instanceof Error ? reason.message : "Could not verify this SolarixAIO order.");
    } finally {
      setSavingMatch(false);
    }
  }

  return <BotSettingsDialog title="SolarixAIO · Delivery" busy={savingMatch} onClose={onClose}>
    <div className="settings-card-body solarix-body">
      <SolarixDeliveryResult receipt={receipt} requestId={order.uniqid} error={error} />
      {error ? <div className="settings-load-error app-panel-soft" role="alert">{error}</div> : null}
      {matching && canMatch ? <form id={matchFormId} className="grid min-w-0 gap-3" onSubmit={event => void submitMatch(event)}>
        <p className="settings-field-note">Copy both values from the same completed order in SolarixAIO.</p>
        <label className="settings-field"><span className="field-label">SolarixAIO Order Ref</span>
          <Input autoFocus autoComplete="off" value={orderRef} onChange={event => setOrderRef(event.target.value)} maxLength={36} disabled={savingMatch} required />
        </label>
        <label className="settings-field"><span className="field-label">SolarixAIO Order ID</span>
          <Input autoComplete="off" value={providerOrderId} onChange={event => setProviderOrderId(event.target.value)} maxLength={200} disabled={savingMatch} required />
        </label>
        {matchError ? <div className="settings-load-error app-panel-soft" role="alert">{matchError}</div> : null}
      </form> : null}
    </div>
    <footer className="settings-card-footer">
      <Button type="button" variant="secondary" size="sm" disabled={savingMatch} onClick={onClose}>Close</Button>
      {matching && canMatch ? <div>
        <Button type="button" variant="secondary" size="sm" disabled={savingMatch} onClick={() => { setMatching(false); setMatchError(""); }}>Cancel match</Button>
        <Button type="submit" form={matchFormId} size="sm" disabled={savingMatch || !orderRef.trim() || !providerOrderId.trim()}>{savingMatch ? "Verifying…" : "Verify delivery"}</Button>
      </div> : canMatch ? <Button type="button" variant="secondary" size="sm" onClick={() => setMatching(true)}>Match existing order</Button>
        : error || receipt?.status === "uncertain" ? <Button type="button" variant="secondary" size="sm" onClick={check}>Check result</Button> : null}
    </footer>
  </BotSettingsDialog>;
}
